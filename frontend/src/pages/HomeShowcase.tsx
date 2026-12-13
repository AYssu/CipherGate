import { useEffect, useRef, useState } from 'react';
import {
  ApiOutlined, AppstoreOutlined, ArrowRightOutlined, CheckCircleFilled,
  CloudDownloadOutlined, CodeOutlined, CrownOutlined, DesktopOutlined, FileSearchOutlined,
  KeyOutlined, LeftOutlined, MobileOutlined, RightOutlined, SafetyCertificateOutlined,
} from '@ant-design/icons';
import './HomeShowcase.css';

const scenarios = [
  {
    title: '桌面软件激活', icon: DesktopOutlined, path: 'developer/license.html', link: '了解卡密授权',
    heading: '把激活和换机交给用户',
    text: '为桌面工具发放月卡或年卡。首次激活时绑定设备，换机后用户可按你设置的规则自助解绑。',
    stages: ['发放卡密', '校验授权', '绑定设备'],
    subject: '桌面专业版', state: '已激活', fields: [['授权方式', '月卡'], ['授权卡密', 'CG93 •••• •••• 8A21'], ['设备绑定', '已绑定当前设备']],
  },
  {
    title: '应用会员续费', icon: CrownOutlined, path: 'portal/recharge.html', link: '查看续费流程',
    heading: '让会员直接在账号内续费',
    text: '为不同应用设置套餐、优惠价和库存。用户在会员中心完成支付，就能查看新的有效期和对应的订单。',
    stages: ['选择套餐', '完成支付', '会员续期'],
    subject: '月度会员', state: '已续费', fields: [['购买时长', '30 天'], ['实付金额', '¥25.00'], ['订单状态', '已支付']],
  },
  {
    title: '客户端版本更新', icon: CloudDownloadOutlined, path: 'developer/application.html', link: '查看版本管理指南',
    heading: '让客户端及时获取新版本',
    text: '上传安装包并填写更新说明。客户端检查版本后获取下载链接，还可为不再兼容的旧版本设置升级要求。',
    stages: ['发布版本', '检查更新', '下载更新包'],
    subject: '客户端更新', state: '可下载', fields: [['当前版本', '2.4.0'], ['最新版本', '2.5.0'], ['更新说明', '新增多设备同步']],
  },
];

function ScenarioGallery({ docs }: { docs: string }) {
  const [current, setCurrent] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  const select = (index: number) => {
    const track = rail.current;
    if (track) track.scrollTo({ left: index * track.clientWidth });
  };
  return (
    <section id="scenarios" className="home-scenarios" aria-labelledby="scenarios-title">
      <div className="home-wrap">
        <div className="home-section-head">
          <h2 id="scenarios-title">应用场景</h2>
          <div className="scene-controls">
            <button type="button" disabled={!current} aria-label="上一个场景" onClick={() => select(current - 1)}><LeftOutlined /></button>
            <button type="button" disabled={current === scenarios.length - 1} aria-label="下一个场景" onClick={() => select(current + 1)}><RightOutlined /></button>
          </div>
        </div>
        <div className="scene-selector" role="group" aria-label="选择应用场景">
          {scenarios.map(({ title, icon: Icon }, i) => (
            <button type="button" key={title} aria-pressed={current === i} aria-controls={`scene-${i}`} onClick={() => select(i)}>
              <Icon aria-hidden="true" />{title}
            </button>
          ))}
        </div>
        <div className="scene-track" ref={rail} onScroll={({ currentTarget }) => {
          const index = Math.round(currentTarget.scrollLeft / currentTarget.clientWidth);
          if (scenarios[index]) setCurrent(index);
        }}>
          {scenarios.map(({ title, icon: Icon, path, link, heading, text, stages, fields, subject, state }, i) => (
            <article key={title} id={`scene-${i}`} className="scene-slide" aria-hidden={current !== i}>
              <div className="scene-story">
                <h3>{heading}</h3>
                <p>{text}</p>
                <a tabIndex={current === i ? 0 : -1} href={`${docs}${path}`}>{link}<ArrowRightOutlined aria-hidden="true" /></a>
              </div>
              <figure className="scenario-sample">
                <figcaption>{title}示例</figcaption>
                <div className="sample-window">
                  <div className="sample-title"><Icon /><strong>{subject}</strong><span><CheckCircleFilled />{state}</span></div>
                  <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                </div>
                <ol>{stages.map(stage => <li key={stage}>{stage}</li>)}</ol>
              </figure>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function IntegrationMap() {
  return <figure className="integration-map" aria-label="桌面客户端、移动应用与第三方服务通过 CipherGate 接入授权、会员及更新服务">
    <div className="map-row map-sources">
      <span><DesktopOutlined />桌面客户端</span><span><MobileOutlined />移动应用</span><span><CodeOutlined />第三方服务</span>
    </div>
    <svg aria-hidden="true" viewBox="0 0 600 200" preserveAspectRatio="none">
      <defs><path id="map-wires" d="M100 0V28Q100 50 122 50H240Q272 50 272 88V110Q272 150 240 150H122Q100 150 100 172V200M300 0V200M500 0V28Q500 50 478 50H360Q328 50 328 88V110Q328 150 360 150H478Q500 150 500 172V200" /></defs>
      <use href="#map-wires" stroke="#3b6093" />
      <use href="#map-wires" className="map-pulses" stroke="#80ceff" strokeWidth="3" strokeDasharray="12 115" />
    </svg>
    <div className="map-hub"><img alt="" src="/favicon.svg" />CipherGate</div>
    <div className="map-row map-services">
      <span><KeyOutlined />授权校验</span><span><CrownOutlined />会员管理</span><span><CloudDownloadOutlined />版本分发</span>
    </div>
  </figure>;
}

const controls = [
  { icon: AppstoreOutlined, title: '按应用管理', copy: '分别维护每个应用的账号、卡密、配置和更新包。' },
  { icon: SafetyCertificateOutlined, title: '按角色授权', copy: '为团队分配菜单和接口权限，按需开放应用管理操作。' },
  { icon: FileSearchOutlined, title: '按调用追溯', copy: '通过订单号、应用和调用结果，定位第三方接入问题。' },
];

export default function HomeShowcase({ docs }: { docs: string }) {
  const integration = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!integration.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: .12 });
    observer.observe(integration.current);
    return () => observer.disconnect();
  }, []);
  return <>
    <ScenarioGallery docs={docs} />
    <section ref={integration} className="home-integration" id="integration" data-visible={visible} aria-labelledby="integration-title">
      <div className="home-wrap">
        <div className="integration-copy">
          <h2 id="integration-title">多端接入，统一管理</h2>
          <p>客户端通过 HTTP 或 WebSocket 接入应用服务。合作方使用独立凭证，在授权范围内办理试用、查询和充值。</p>
          <a href={`${docs}developer/api-integration.html`}><ApiOutlined />查看 API 文档 <ArrowRightOutlined /></a>
        </div>
        <IntegrationMap />
        <div className="integration-controls">
          {controls.map(({ icon: Icon, title, copy }) => <div key={title}>
            <h3><Icon />{title}</h3><p>{copy}</p>
          </div>)}
        </div>
      </div>
    </section>
  </>;
}
