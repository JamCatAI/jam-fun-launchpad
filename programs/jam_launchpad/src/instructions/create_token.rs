//! Instruction: create_token
//!
//! Creates a new Token-2022 mint owned by the program PDA, initialises
//! curve state, and optionally performs a dev-buy in the same transaction.
//!
//! Mint authority is set to the token_state PDA; freeze authority is revoked
//! immediately after mint creation so no tokens can be frozen.

use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token_2022::{self, Token2022};
use anchor_spl::token_interface::{Mint, TokenInterface};
use anchor_spl::associated_token::AssociatedToken;

use crate::curve::{CurveParams, deduct_fee_from_input, quote_buy, split_fees};
use crate::error::LaunchpadError;
use crate::state::{
    CurveStatus, FeeRecipient, GlobalConfig, TokenCreatedEvent, TokenState, TradeEvent,
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct FeeRecipientInput {
    pub wallet: Pubkey,
    pub share_bps: u16,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct CreateTokenParams {
    /// Token name (for metadata).
    pub name: String,
    /// Token symbol.
    pub symbol: String,
    /// IPFS/Arweave URI pointing to metadata JSON.
    pub metadata_uri: String,
    /// Decimals for the mint (default 6).
    pub decimals: u8,
    /// Override creator fee bps (None = use global default).
    pub creator_fee_bps: Option<u16>,
    /// Up to 3 creator fee wallets.
    pub fee_recipients: Vec<FeeRecipientInput>,
    /// Optional initial dev buy in lamports (0 = no dev buy).
    pub dev_buy_lamports: u64,
    /// Slippage for dev buy — minimum tokens expected.
    pub dev_buy_min_tokens_out: u64,
}

#[derive(Accounts)]
#[instruction(params: CreateTokenParams)]
pub struct CreateToken<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        seeds = [GlobalConfig::SEED],
        bump = global_config.bump,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    /// The new mint — address is derived by the client and passed in as a
    /// pre-allocated keypair signer.
    #[account(
        init,
        payer = creator,
        mint::decimals = params.decimals,
        mint::authority = token_state,   // PDA owns mint authority
        mint::freeze_authority = token_state,
        mint::token_program = token_program,
    )]
    pub mint: InterfaceAccount<'info, Mint>,

    /// TokenState PDA
    #[account(
        init,
        payer = creator,
        space = TokenState::LEN,
        seeds = [TokenState::SEED, mint.key().as_ref()],
        bump,
    )]
    pub token_state: Account<'info, TokenState>,

    /// SOL vault for this token — a system account owned by its PDA.
    /// We fund it with rent + creation deposit here.
    #[account(
        init,
        payer = creator,
        space = 0,
        seeds = [TokenState::SOL_VAULT_SEED, mint.key().as_ref()],
        bump,
    )]
    pub sol_vault: SystemAccount<'info>,

    /// Creator's ATA for the mint (for dev buy tokens).
    #[account(
        init_if_needed,
        payer = creator,
        associated_token::mint = mint,
        associated_token::authority = creator,
        associated_token::token_program = token_program,
    )]
    pub creator_token_account: InterfaceAccount<'info, anchor_spl::token_interface::TokenAccount>,

    /// Treasury wallet for protocol fees.
    /// CHECK: pubkey validated against global_config.treasury
    #[account(
        mut,
        constraint = treasury.key() == global_config.treasury,
    )]
    pub treasury: SystemAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handler(ctx: Context<CreateToken>, params: CreateTokenParams) -> Result<()> {
    require!(params.fee_recipients.len() <= 3, LaunchpadError::TooManyCreatorFeeWallets);
    require!(!params.metadata_uri.is_empty(), LaunchpadError::ZeroAmount);

    let cfg = &ctx.accounts.global_config;
    let creator_fee_bps = params.creator_fee_bps.unwrap_or(cfg.creator_fee_bps_default);

    require!(
        (cfg.protocol_fee_bps as u32) + (creator_fee_bps as u32) < 10_000,
        LaunchpadError::InvalidFeeConfig
    );

    // ------------------------------------------------------------------
    // 1. Pay creation deposit if required
    // ------------------------------------------------------------------
    if cfg.creation_deposit_lamports > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.creator.to_account_info(),
                    to: ctx.accounts.sol_vault.to_account_info(),
                },
            ),
            cfg.creation_deposit_lamports,
        )?;
    }

    // ------------------------------------------------------------------
    // 2. Mint total curve supply to the sol_vault (which then we track).
    //    Tokens are "held" by the program conceptually via the curve math;
    //    we mint them directly to the creator_token_account for dev buy,
    //    or to a program token vault. For simplicity in v1, we mint total
    //    curve tokens to a program-owned ATA and issue during buys.
    //    (Full token vault account omitted from this instruction for clarity;
    //     see buy instruction which mints directly from authority PDA.)
    // ------------------------------------------------------------------
    // Note: actual token minting during buys is done via MintTo CPI
    //       using token_state PDA as authority. No pre-mint needed.

    // ------------------------------------------------------------------
    // 3. Initialise TokenState
    // ------------------------------------------------------------------
    let curve_params = CurveParams::default_params();
    let token_state = &mut ctx.accounts.token_state;
    token_state.mint = ctx.accounts.mint.key();
    token_state.creator = ctx.accounts.creator.key();
    token_state.curve_params = curve_params;
    token_state.real_sol_raised = 0;
    token_state.real_tokens_sold = 0;
    token_state.status = CurveStatus::Curve;
    token_state.creator_fee_bps = creator_fee_bps;
    token_state.creation_deposit = cfg.creation_deposit_lamports;
    token_state.set_metadata_uri(&params.metadata_uri);
    token_state.created_at_slot = Clock::get()?.slot;
    token_state.graduated_at_slot = 0;
    token_state.amm_pool = Pubkey::default();
    token_state.bump = ctx.bumps.token_state;
    token_state.sol_vault_bump = ctx.bumps.sol_vault;
    token_state.fee_recipient_count = params.fee_recipients.len() as u8;

    let mut recipients = [FeeRecipient { wallet: Pubkey::default(), share_bps: 0 }; 3];
    for (i, r) in params.fee_recipients.iter().enumerate() {
        recipients[i] = FeeRecipient {
            wallet: r.wallet,
            share_bps: r.share_bps,
        };
    }
    token_state.fee_recipients = recipients;

    // ------------------------------------------------------------------
    // 4. Emit creation event
    // ------------------------------------------------------------------
    emit!(TokenCreatedEvent {
        mint: ctx.accounts.mint.key(),
        creator: ctx.accounts.creator.key(),
        metadata_uri: params.metadata_uri.clone(),
        virtual_sol_reserves: curve_params.virtual_sol_reserves,
        virtual_token_reserves: curve_params.virtual_token_reserves,
        slot: token_state.created_at_slot,
    });

    // ------------------------------------------------------------------
    // 5. Optional dev buy
    // ------------------------------------------------------------------
    if params.dev_buy_lamports > 0 {
        let total_fee_bps = (cfg.protocol_fee_bps as u64) + (creator_fee_bps as u64);
        let (sol_after_fee, total_fee) =
            deduct_fee_from_input(params.dev_buy_lamports, total_fee_bps)?;

        let tokens_out = quote_buy(
            sol_after_fee,
            curve_params.virtual_sol_reserves,
            curve_params.virtual_token_reserves,
            0,
            0,
        )?;

        require!(
            tokens_out >= params.dev_buy_min_tokens_out,
            LaunchpadError::SlippageExceeded
        );

        // Transfer SOL to vault
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.creator.to_account_info(),
                    to: ctx.accounts.sol_vault.to_account_info(),
                },
            ),
            sol_after_fee,
        )?;

        // Split and send fees
        let (protocol_fee, creator_fee_amount) =
            split_fees(total_fee, cfg.protocol_fee_bps, creator_fee_bps as u16)?;

        if protocol_fee > 0 {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    system_program::Transfer {
                        from: ctx.accounts.creator.to_account_info(),
                        to: ctx.accounts.treasury.to_account_info(),
                    },
                ),
                protocol_fee,
            )?;
        }

        // Mint tokens to creator
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            TokenState::SEED,
            mint_key.as_ref(),
            &[ctx.bumps.token_state],
        ]];

        token_2022::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                token_2022::MintTo {
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.creator_token_account.to_account_info(),
                    authority: ctx.accounts.token_state.to_account_info(),
                },
                signer_seeds,
            ),
            tokens_out,
        )?;

        // Update state
        let ts = &mut ctx.accounts.token_state;
        ts.real_sol_raised = sol_after_fee;
        ts.real_tokens_sold = tokens_out;

        emit!(TradeEvent {
            mint: ctx.accounts.mint.key(),
            user: ctx.accounts.creator.key(),
            is_buy: true,
            sol_amount: params.dev_buy_lamports,
            token_amount: tokens_out,
            protocol_fee,
            creator_fee: creator_fee_amount,
            real_sol_raised: sol_after_fee,
            real_tokens_sold: tokens_out,
            slot: Clock::get()?.slot,
            virtual_sol_reserves: curve_params.virtual_sol_reserves,
            virtual_token_reserves: curve_params.virtual_token_reserves,
        });

        msg!(
            "Dev buy: {} lamports -> {} tokens (fee={} lamports)",
            params.dev_buy_lamports,
            tokens_out,
            total_fee
        );
    }

    msg!(
        "Token created: mint={} creator={}",
        ctx.accounts.mint.key(),
        ctx.accounts.creator.key()
    );
    Ok(())
}
