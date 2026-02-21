/**
 * Pluggable IPFS/metadata upload interface.
 *
 * Implement this interface to swap between:
 *   - LocalStubAdapter  (dev/test, stores on disk)
 *   - PinataAdapter     (production)
 *   - NFTStorageAdapter (alternative)
 */

export interface MetadataJson {
  name: string;
  symbol: string;
  description: string;
  image: string; // IPFS URI or HTTPS
  external_url?: string;
  attributes?: Array<{ trait_type: string; value: string }>;
  properties?: {
    files?: Array<{ uri: string; type: string }>;
    category?: string;
  };
}

export interface UploadResult {
  uri: string;      // Full metadata URI (ipfs://... or https://...)
  imageUri: string; // Image URI
}

export interface IpfsAdapter {
  uploadImage(file: Blob | Buffer, fileName: string): Promise<string>;
  uploadMetadata(metadata: MetadataJson): Promise<string>;
}

// ─── Local stub (stores in-memory or to a local server) ──────────────────────

export class LocalStubAdapter implements IpfsAdapter {
  private store = new Map<string, string>();
  private counter = 0;

  async uploadImage(_file: Blob | Buffer, fileName: string): Promise<string> {
    const cid = `QmLocal${++this.counter}${fileName.replace(/[^a-z0-9]/gi, "")}`;
    this.store.set(cid, `local://${fileName}`);
    return `ipfs://${cid}`;
  }

  async uploadMetadata(metadata: MetadataJson): Promise<string> {
    const cid = `QmLocalMeta${++this.counter}`;
    this.store.set(cid, JSON.stringify(metadata));
    return `ipfs://${cid}`;
  }
}

// ─── Pinata adapter ───────────────────────────────────────────────────────────

export class PinataAdapter implements IpfsAdapter {
  private readonly gateway: string;
  private readonly jwt: string;

  constructor(jwt: string, gateway = "https://gateway.pinata.cloud/ipfs/") {
    this.jwt = jwt;
    this.gateway = gateway;
  }

  async uploadImage(file: Blob | Buffer, fileName: string): Promise<string> {
    const formData = new FormData();
    const blob = file instanceof Buffer ? new Blob([file]) : file;
    formData.append("file", blob, fileName);
    formData.append(
      "pinataMetadata",
      JSON.stringify({ name: fileName })
    );

    const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.jwt}` },
      body: formData,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Pinata upload failed: ${text}`);
    }

    const data = (await res.json()) as { IpfsHash: string };
    return `ipfs://${data.IpfsHash}`;
  }

  async uploadMetadata(metadata: MetadataJson): Promise<string> {
    const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.jwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        pinataContent: metadata,
        pinataMetadata: { name: `${metadata.symbol}-metadata.json` },
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Pinata metadata upload failed: ${text}`);
    }

    const data = (await res.json()) as { IpfsHash: string };
    return `ipfs://${data.IpfsHash}`;
  }

  /** Convert ipfs:// URI to HTTPS via this gateway. */
  toHttps(ipfsUri: string): string {
    return ipfsUri.replace("ipfs://", this.gateway);
  }
}
