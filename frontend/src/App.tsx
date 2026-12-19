import React, { Suspense, useEffect } from 'react';
import { ConfigProvider, Empty } from 'antd';
// Use the ESM locale directly: the CommonJS compatibility entry can wrap it in another default export.
import zhCN from 'antd/es/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { RouterProvider } from 'react-router-dom';
import { router } from './router';
import { ThemeProvider } from './theme';
import { useTheme } from './theme/context';
import '@uiw/react-md-editor/markdown-editor.css';
import './App.css';
import './components/DialogLayout.css';

dayjs.locale('zh-cn');

const antdZhCN = {
  ...zhCN,
  Pagination: {
    ...zhCN.Pagination,
    items_per_page: '条/页',
    jump_to: '跳至',
    jump_to_confirm: '确定',
    page: '页',
  },
};
const localizedModalClose = {
  closable: { 'aria-label': '关闭弹窗' },
  classNames: { header: 'cg-dialog-header', footer: 'cg-dialog-footer' },
};
const localizedDrawerClose = { closable: { 'aria-label': '关闭面板' } };

const ThemedApp: React.FC = () => {
  const { themeConfig } = useTheme();

  useEffect(() => {
    // Static Modal/message/notification calls render outside the application context.
    ConfigProvider.config({
      holderRender: children => <ConfigProvider locale={antdZhCN} theme={themeConfig} modal={localizedModalClose} drawer={localizedDrawerClose}>{children}</ConfigProvider>,
    });
  }, [themeConfig]);

  return (
    <ConfigProvider
      locale={antdZhCN}
      theme={themeConfig}
      modal={localizedModalClose}
      drawer={localizedDrawerClose}
      renderEmpty={() => <Empty description="暂无数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
    >
      <Suspense fallback={<div role="status" style={{ padding: 32, textAlign: 'center' }}>正在加载页面…</div>}><RouterProvider router={router} /></Suspense>
    </ConfigProvider>
  );
};

const App: React.FC = () => {
  return (
    <ThemeProvider>
      <ThemedApp />
    </ThemeProvider>
  );
};

export default App;
