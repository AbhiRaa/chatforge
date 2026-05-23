import type { ShipmentTracking } from '@chatforge/core';
import { validateOutboundUrlSync } from '../../lib/url-guard.js';

export interface ShiprocketConfig {
  email: string;
  password: string;
  baseUrl?: string;
}

interface ShiprocketTrackingResponse {
  tracking_data: {
    track_status: number;
    shipment_status: number;
    shipment_track: Array<{
      awb_code: string;
      courier_name: string;
      current_status: string;
      delivered_date: string;
      edd: string;
      pickup_date: string;
    }>;
    shipment_track_activities: Array<{
      date: string;
      activity: string;
      location: string;
      sr_status: string;
    }>;
    track_url: string;
  };
}

interface ShiprocketOrderResponse {
  data: Array<{
    id: number;
    channel_order_id: string;
    shipments: Array<{
      id: number;
      awb_code: string;
      courier_name: string;
      status: string;
    }>;
  }>;
}

const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;

export class ShiprocketAdapter {
  private readonly baseUrl: string;
  private token: string | null = null;
  private tokenExpiry = 0;

  constructor(private readonly config: ShiprocketConfig) {
    const baseUrl = (config.baseUrl ?? 'https://apiv2.shiprocket.in/v1/external').replace(/\/$/, '');
    if (config.baseUrl) {
      validateOutboundUrlSync(config.baseUrl);
    }
    this.baseUrl = baseUrl;
  }

  async trackByAwb(awbCode: string): Promise<ShipmentTracking | null> {
    const token = await this.getToken();

    const response = await fetch(
      `${this.baseUrl}/courier/track/awb/${encodeURIComponent(awbCode)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (!response.ok) {
      if (response.status === 404) return null;
      throw new Error(`Shiprocket tracking error: ${response.status}`);
    }

    const body = (await response.json()) as ShiprocketTrackingResponse;
    return this.mapTracking(body);
  }

  async trackByOrderId(orderId: string): Promise<ShipmentTracking | null> {
    const token = await this.getToken();

    const response = await fetch(
      `${this.baseUrl}/orders?channel_order_id=${encodeURIComponent(orderId)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (!response.ok) return null;

    const orderData = (await response.json()) as ShiprocketOrderResponse;
    const order = orderData.data?.[0];
    const shipment = order?.shipments?.[0];

    if (!shipment?.awb_code) return null;

    return this.trackByAwb(shipment.awb_code);
  }

  private mapTracking(body: ShiprocketTrackingResponse): ShipmentTracking | null {
    const track = body.tracking_data?.shipment_track?.[0];
    if (!track) return null;

    const activities = body.tracking_data.shipment_track_activities ?? [];
    const latestActivity = activities[0];

    // Full journey for the timeline, most-recent first (Shiprocket's order).
    const events = activities
      .filter((a) => a.activity)
      .map((a) => ({
        message: a.activity,
        ...(a.location ? { location: a.location } : {}),
        ...(a.date ? { timestamp: a.date } : {}),
      }));

    return {
      trackingNumber: track.awb_code,
      carrier: track.courier_name,
      status: track.current_status,
      estimatedDelivery: track.edd || undefined,
      trackingUrl: body.tracking_data.track_url || undefined,
      currentLocation: latestActivity?.location || undefined,
      lastUpdate: latestActivity?.date || undefined,
      events,
    };
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiry - TOKEN_REFRESH_BUFFER_MS) {
      return this.token;
    }

    const response = await fetch(`${this.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: this.config.email,
        password: this.config.password,
      }),
    });

    if (!response.ok) {
      throw new Error(`Shiprocket auth failed: ${response.status}`);
    }

    const data = (await response.json()) as { token: string };
    this.token = data.token;
    // Shiprocket tokens expire after 10 days
    this.tokenExpiry = Date.now() + 10 * 24 * 60 * 60 * 1000;
    return this.token;
  }
}
