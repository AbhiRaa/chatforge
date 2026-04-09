export interface WooCommerceConfig {
  url: string;
  consumerKey: string;
  consumerSecret: string;
}

export class WooCommerceAdapter {
  constructor(readonly config: WooCommerceConfig) {}

  async getProducts(): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async getOrders(): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
