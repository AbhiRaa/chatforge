export interface ShiprocketConfig {
  email: string;
  password: string;
}

export class ShiprocketAdapter {
  constructor(readonly config: ShiprocketConfig) {}

  async trackShipment(_trackingId: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async getShipmentStatus(_orderId: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
