import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ConfigProvider, type ThemeConfig } from 'antd';
import { ArrowLeftOutlined, InfoCircleOutlined } from '@ant-design/icons';
import './PublicServiceLayout.css';

type Props = { title: string; description: string; children: ReactNode; help?: ReactNode };

const serviceTheme: ThemeConfig = {
  token: {
    fontFamily: 'var(--sans)',
    colorPrimary: '#175bc1',
    colorText: '#172b42',
    colorTextSecondary: '#586c82',
    colorTextPlaceholder: '#79899d',
    colorBorder: '#ced9e6',
    borderRadius: 7,
    controlHeight: 40,
    controlHeightLG: 40,
    fontSize: 14,
  },
};

// A perspective drawing of the open gate and check mark in the app icon.
function GateIllustration() {
  return (
    <svg className="public-service-gate" viewBox="0 0 360 248" aria-hidden="true" fill="none">
      <g stroke="#264a73" strokeLinejoin="round">
        <path d="M0 160 180 96l180 64M0 184l180-64 180 64M0 208l180-64 180 64M0 232l180-64 180 64M22 248l158-56 158 56M90 248l90-32 90 32" />
        <path d="M0 160l248 88M0 184l180 64M0 208l112 40M0 232l45 16M360 160l-248 88M360 184l-180 64M360 208l-112 40M360 232l-45 16" />
        <path d="M72 175V53l108-38 108 38v122M97 184V65l83-30 83 30v119" strokeDasharray="4 5" />
      </g>
      <path d="m127 166 62 10-90 72H0v-6z" fill="#123661" />
      <path d="m127 166 53-19 57 20-57 20z" fill="#3883ec" />
      <path d="m127 166 53 21v-5l-53-20z" fill="#77bcfa" />
      <path d="M127 162V50l53-19v112z" fill="#579ef6" />
      <path d="M137 158V57l43-16v102z" fill="#175bc1" />
      <path d="M180 31l57 21v115l-57-20z" fill="#104389" stroke="#62a7fc" />
      <path d="m180 31 39 23v129l-39-36z" fill="#2373e4" stroke="#90c5ff" />
      <path d="m151 103 20 17 32-46" stroke="white" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M209 120v9" stroke="#bcddff" strokeWidth="3" strokeLinecap="round" />
      <g fill="#87c2ff">
        <circle cx="72" cy="53" r="2.5" /><circle cx="288" cy="53" r="2.5" />
        <circle cx="72" cy="175" r="2.5" /><circle cx="288" cy="175" r="2.5" />
      </g>
    </svg>
  );
}

export default function PublicServiceLayout({ title, description, children, help }: Props) {
  return (
    <ConfigProvider theme={serviceTheme}>
      <div className="public-service">
      <a className="cg-skip-link" href="#cg-main-content" onClick={event => {
        event.preventDefault();
        const main = document.getElementById("cg-main-content");
        main?.focus();
        main?.scrollIntoView({ block: "start" });
      }}>跳到主要内容</a>
        <header className="public-service-header">
          <Link to="/" className="public-service-brand"><img src="/favicon.svg" alt="" />CipherGate</Link>
          <Link to="/"><ArrowLeftOutlined aria-hidden="true" /> 返回首页</Link>
        </header>
        <main className="public-service-main" id="cg-main-content" tabIndex={-1}>
          <section className="public-service-panel" aria-label={title}>
            <header className="public-service-intro">
              <h1>{title}</h1>
              <p>{description}</p>
              <GateIllustration />
            </header>
            <div className="public-service-content">
              {children}
              {help && <div className="public-service-help"><InfoCircleOutlined aria-hidden="true" />{help}</div>}
            </div>
          </section>
        </main>
      </div>
    </ConfigProvider>
  );
}
