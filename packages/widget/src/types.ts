export interface WidgetConfig {
  tenantId: string;
  apiUrl: string;
  containerId?: string;
  theme?: WidgetTheme;
}

export interface WidgetTheme {
  primaryColor?: string;
  fontFamily?: string;
  borderRadius?: string;
  headerTitle?: string;
}
