import { useTheme } from '../hooks/use-theme.js';

export interface ChartColors {
  primary: string;
  secondary: string;
  success: string;
  bar: string;
  grid: string;
  axisText: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
}

const LIGHT: ChartColors = {
  primary: '#4F46E5',
  secondary: '#6366F1',
  success: '#10B981',
  bar: '#818CF8',
  grid: '#f0f0f0',
  axisText: '#6b7280',
  tooltipBg: '#ffffff',
  tooltipBorder: '#e5e7eb',
  tooltipText: '#111827',
};

const DARK: ChartColors = {
  primary: '#818CF8',
  secondary: '#A5B4FC',
  success: '#34D399',
  bar: '#A5B4FC',
  grid: '#334155',
  axisText: '#94a3b8',
  tooltipBg: '#1e293b',
  tooltipBorder: '#334155',
  tooltipText: '#e2e8f0',
};

export function useChartColors(): ChartColors {
  const { resolved } = useTheme();
  return resolved === 'dark' ? DARK : LIGHT;
}
