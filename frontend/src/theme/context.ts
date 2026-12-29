import { createContext, useContext } from 'react';
import type { ThemeConfig } from 'antd';

// ─── Theme presets ───────────────────────────────────────────
export interface ThemePreset {
  key: string;
  label: string;
  color: string;
  config: ThemeConfig;
}

const THEME_PRESETS: ThemePreset[] = [
  { key: 'blue', label: '海湾蓝', color: '#175bc1' },
  { key: 'emerald', label: '翡翠绿', color: '#087862' },
  { key: 'purple', label: '优雅紫', color: '#6941ae' },
  { key: 'volcano', label: '火山橙', color: '#b44413' },
].map(preset => ({
  ...preset,
  config: {
    token: {
      colorPrimary: preset.color, colorLink: preset.color, colorSuccess: '#146c55', colorWarning: '#945315', colorError: '#b42318',
      colorText: '#172b42', colorTextSecondary: '#586c82', colorTextPlaceholder: '#586c82',
      colorBorder: '#ccd7e3', colorBorderSecondary: '#e3e9f0', colorBgLayout: '#fff',
      fontFamily: 'var(--sans)', fontSize: 14, lineHeight: 1.57, borderRadius: 7, controlHeight: 36,
    },
    components: {
      Button: { primaryShadow: 'none', defaultShadow: 'none', autoInsertSpace: false },
      Menu: { itemBg: 'transparent', subMenuItemBg: 'transparent', itemHeight: 38, activeBarBorderWidth: 0 },
      Table: { headerBg: '#f5f8fc', headerColor: '#53687e', headerSplitColor: 'transparent', cellPaddingBlockMD: 10, cellPaddingInlineMD: 12, rowHoverBg: '#f8faff' },
      Card: { headerFontSize: 16, bodyPadding: 20 },
    },
  },
}));

export { THEME_PRESETS };

// ─── Context ─────────────────────────────────────────────────
interface ThemeContextValue {
  themeKey: string;
  themePreset: ThemePreset;
  themeConfig: ThemeConfig;
  setTheme: (key: string) => void;
}

export const ThemeContext = createContext<ThemeContextValue>({
  themeKey: 'emerald',
  themePreset: THEME_PRESETS[0],
  themeConfig: THEME_PRESETS[0].config,
  setTheme: () => {},
});

export const useTheme = () => useContext(ThemeContext);
