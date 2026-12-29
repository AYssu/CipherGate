import { getAllApplicationOptions } from '../services/applicationService';
import { Segmented, Select } from 'antd';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Empty, Grid, Modal, Pagination, Skeleton, Tag, Tooltip, message } from 'antd';
import {
  AppstoreOutlined, ApiOutlined, InfoCircleOutlined, KeyOutlined, LockOutlined,
  LoginOutlined, ReloadOutlined, RightOutlined, SettingOutlined, TeamOutlined,
  UserAddOutlined, UserOutlined,
} from '@ant-design/icons';
import ResponsiveChart from './ResponsiveChart';
import LoginAccessPanel from './LoginAccessPanel';
import {
  activityApi, dashboardApi, type ActivityLog, type DashboardOnlineStats,
  type DashboardOverview, type DashboardTodayStats, type DashboardTrendPoint, type User,
} from '../services';
import './DashboardContent.css';
import { getMyAgentLedger, listMyAgents, type AgentLedgerEntry, type MyAgentSummary } from '../services/appAgentService';

const quotaLabels: Record<string, string> = {
  DAY: '日卡', WEEK: '周卡', MONTH: '月卡', QUARTER: '季卡',
  HALF_YEAR: '半年卡', YEAR: '年卡', PERMANENT: '永久卡', CUSTOM: '自定义卡',
};
const balanceFormat = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });

interface DashboardContentProps {
  userInfo?: User | null;
  isAdmin: () => boolean;
  setSelectedMenu: (menu: string) => void;
}

function count(value?: number) {
  return value?.toLocaleString() ?? '—';
}

function RegistrationTrend({ data, mobile }: { data: DashboardTrendPoint[]; mobile: boolean }) {
  const axisLabel = { color: '#586c82', fontSize: mobile ? 11 : 12, hideOverlap: true };
  const option = {
    animation: false,
    tooltip: { trigger: 'axis', confine: true },
    legend: {
      top: 0, left: 0, itemGap: mobile ? 10 : 18, itemWidth: 15, itemHeight: 9,
      textStyle: { color: '#586c82', fontSize: 12 },
    },
    grid: { left: 2, right: 2, top: 34, bottom: 6, outerBoundsMode: 'same' },
    xAxis: {
      type: 'category', data: data.map(point => point.date.slice(5).replace('-', '/')),
      axisLabel, axisTick: { show: false }, axisLine: { lineStyle: { color: '#e3e9f0' } },
    },
    yAxis: ['注册人数', '登录次数'].map((name, index) => ({
      name, type: 'value', minInterval: 1, axisLabel, nameGap: 10,
      nameLocation: 'end', nameTextStyle: { color: axisLabel.color, fontSize: axisLabel.fontSize, align: index ? 'right' : 'left' },
      splitLine: { show: !index, lineStyle: { color: '#e3e9f0', type: 'dashed' } },
    })),
    series: [
      {
        name: '注册', type: 'bar', barMaxWidth: 28,
        itemStyle: { color: '#adcaf3', borderRadius: [3, 3, 0, 0] },
        data: data.map(point => point.appUserRegistered),
      },
      {
        name: '终端登录', type: 'line', yAxisIndex: 1, symbol: 'circle', symbolSize: 6,
        color: '#175bc1', lineStyle: { width: 2.5 }, data: data.map(point => point.appUserWsLogin),
      },
    ],
  };
  return (
    <ResponsiveChart option={option} height={mobile ? 205 : 245} />
  );
}

function CardLoginTrend({ data }: { data: DashboardTrendPoint[] }) {
  return <ResponsiveChart height={190} option={{
    tooltip: { trigger: 'axis' },
    grid: { left: 48, right: 18, top: 16, bottom: 30 },
    xAxis: { type: 'category', data: data.map(point => point.date.slice(5).replace('-', '/')) },
    yAxis: { type: 'value', minInterval: 1 },
    series: [{ name: '卡密登录', type: 'line', color: '#107b80', data: data.map(point => point.cardLogin) }],
  }} />;
}

const DashboardContent: React.FC<DashboardContentProps> = ({
  userInfo,
  isAdmin,
  setSelectedMenu
}) => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md; // < 768px
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [scope, setScope] = useState<{ all: boolean; appId?: number }>({ all: false });
  const [apps, setApps] = useState<{ label: string; value: number }[]>([]);
  const admin = isAdmin();
  useEffect(() => {
    if (admin) void getAllApplicationOptions().then(result => setApps(result.data.records.map(app => ({
      value: app.id, label: app.appName + ' · #' + app.id,
    })))).catch(() => message.error('应用列表加载失败'));
  }, [admin]);
  const [refresh, setRefresh] = useState(0);
  const [myAgents, setMyAgents] = useState<MyAgentSummary[]>([]);
  const [ledgerApp, setLedgerApp] = useState<MyAgentSummary>();
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerResult, setLedgerResult] = useState<{ records: AgentLedgerEntry[]; total: number }>();
  const [ledgerFailed, setLedgerFailed] = useState(false);
  const [ledgerRetry, setLedgerRetry] = useState(0);
  useEffect(() => {
    if (!ledgerApp) return;
    let active = true;
    setLedgerResult(undefined);
    setLedgerFailed(false);
    void getMyAgentLedger(ledgerApp.appId, ledgerPage).then(result => {
      if (!active) return;
      if (result.code !== 200 || !result.data) throw new Error('流水加载失败');
      setLedgerResult(result.data);
    }).catch(() => { if (active) setLedgerFailed(true); });
    return () => { active = false; };
  }, [ledgerApp, ledgerPage, ledgerRetry]);
  const [agentLoadFailed, setAgentLoadFailed] = useState(false);
  const [agentRefresh, setAgentRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    void listMyAgents().then(result => {
      if (!active) return;
      if (result.code !== 200 || !Array.isArray(result.data)) {
        setAgentLoadFailed(true);
        return;
      }
      setMyAgents(result.data);
      setAgentLoadFailed(false);
    }).catch(() => { if (active) setAgentLoadFailed(true); });
    return () => { active = false; };
  }, [refresh, agentRefresh, userInfo?.id]);
  const [failed, setFailed] = useState(false);
  const [recentActivities, setRecentActivities] = useState<ActivityLog[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [allActivitiesVisible, setAllActivitiesVisible] = useState(false);
  const [allActivities, setAllActivities] = useState<ActivityLog[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [loadingAllActivities, setLoadingAllActivities] = useState(false);
  const [markingAllActivitiesRead, setMarkingAllActivitiesRead] = useState(false);
  const [todayStats, setTodayStats] = useState<DashboardTodayStats | null>(null);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [onlineStats, setOnlineStats] = useState<DashboardOnlineStats | null>(null);
  const [trend7d, setTrend7d] = useState<DashboardTrendPoint[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);

  useEffect(() => {
    setOverview(null);
    setTodayStats(null);
    setOnlineStats(null);
    setTrend7d([]);
    setUpdatedAt(null);
    let disposed = false;
    const load = async () => {
      setLoadingOverview(true);
      const [today, overview, online, trend] = await Promise.allSettled([
        dashboardApi.getTodayStats(scope), dashboardApi.getOverview(scope),
        dashboardApi.getOnline(scope), dashboardApi.getTrend7d(scope),
      ]);
      if (disposed) return;
      if (today.status === 'fulfilled') setTodayStats(today.value.data);
      if (overview.status === 'fulfilled') setOverview(overview.value.data);
      if (online.status === 'fulfilled') setOnlineStats(online.value.data);
      if (trend.status === 'fulfilled') setTrend7d(trend.value.data ?? []);
      const failed = [today, overview, online, trend].some(result => result.status === 'rejected');
      setFailed(failed);
      if (!failed) setUpdatedAt(new Date());
      setLoadingOverview(false);
    };
    void load();
    const interval = window.setInterval(load, 60_000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [refresh, scope]);

  // 获取最近活动（默认5条）
  useEffect(() => {
    const fetchActivities = async () => {
      setLoadingActivities(true);
      try {
        const result = await activityApi.getRecentActivities(5);
        setRecentActivities(result.data || []);
      } catch (error) {
        console.error('获取活动日志失败:', error);
        message.error('获取活动日志失败');
      } finally {
        setLoadingActivities(false);
      }
    };

    fetchActivities();
    // 每30秒刷新一次
    const interval = setInterval(fetchActivities, 30000);
    return () => clearInterval(interval);
  }, []);

  // 格式化时间为相对时间
  const formatRelativeTime = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diff = now.getTime() - date.getTime();

    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes}分钟前`;
    if (hours < 24) return `${hours}小时前`;
    if (days < 7) return `${days}天前`;
    return date.toLocaleDateString();
  };

  // 获取重要程度的显示样式
  const getImportanceBadge = (level: string) => {
    const levelMap: Record<string, { color: string; text: string }> = {
      'LOW': { color: 'default', text: '低' },
      'MEDIUM': { color: 'blue', text: '中' },
      'HIGH': { color: 'orange', text: '高' },
      'URGENT': { color: 'red', text: '紧急' }
    };
    return levelMap[level] || levelMap['LOW'];
  };

  // 判断是否需要显示已读状态（只有 MEDIUM、HIGH、URGENT 需要）
  const needReadStatus = (level: string) => {
    return ['MEDIUM', 'HIGH', 'URGENT'].includes(level);
  };

  // 只强调重要且未读的活动
  const showImportantBadge = (level: string, isRead: boolean) => {
    return !isRead && ['HIGH', 'URGENT'].includes(level);
  };

  // 标记活动为已读
  const handleMarkAsRead = async (id: number) => {
    try {
      await activityApi.markAsRead(id);
      // 刷新活动列表
      const result = await activityApi.getRecentActivities(5);
      setRecentActivities(result.data || []);
      // 如果弹窗打开，也刷新弹窗列表
      if (allActivitiesVisible) {
        fetchAllActivities(currentPage, pageSize);
      }
      window.dispatchEvent(new Event('ciphergate-unread-refresh'));
      message.success('已标记为已读');
    } catch (error) {
      console.error('标记已读失败:', error);
      message.error('标记已读失败');
    }
  };

  // 一键标记所有活动为已读
  const handleMarkAllAsRead = async () => {
    if (markingAllActivitiesRead) return;

    setMarkingAllActivitiesRead(true);
    try {
      await activityApi.markAllAsRead();

      const recentResult = await activityApi.getRecentActivities(5);
      setRecentActivities(recentResult.data || []);

      if (allActivitiesVisible) {
        await fetchAllActivities(currentPage, pageSize);
      }

      window.dispatchEvent(new Event('ciphergate-unread-refresh'));
      message.success('已将全部活动标记为已读');
    } catch (error) {
      console.error('全部标记已读失败:', error);
      message.error('全部标记已读失败');
    } finally {
      setMarkingAllActivitiesRead(false);
    }
  };

  // 打开全部活动弹窗
  const handleShowAllActivities = () => {
    setAllActivitiesVisible(true);
    fetchAllActivities(1, pageSize);
  };

  // 获取全部活动（分页）
  const fetchAllActivities = async (page: number, size: number) => {
    setLoadingAllActivities(true);
    try {
      const result = await activityApi.getRecentActivitiesPage(page, size);
      const data = result.data;
      setAllActivities(data.records || []);
      setTotal(data.total || 0);
      setCurrentPage(page);
    } catch (error) {
      console.error('获取活动日志失败:', error);
      message.error('获取活动日志失败');
    } finally {
      setLoadingAllActivities(false);
    }
  };

  // 处理分页变化
  const handlePageChange = (page: number, size: number) => {
    setPageSize(size);
    fetchAllActivities(page, size);
  };

  const metrics = [
    { label: '今日注册', value: todayStats?.appUserRegisteredToday, unit: '人', icon: <UserAddOutlined /> },
    { label: '今日终端登录', value: todayStats?.appUserWsLoginToday, unit: '次', icon: <LoginOutlined /> },
    { label: '终端用户总数', value: overview?.appUserTotal, unit: '人', icon: <TeamOutlined /> },
    { label: '在线用户', value: onlineStats?.appUserOnlineCount, unit: '人', icon: <ApiOutlined /> },
  ];
  const summary = [
    { label: '在线卡密（近 5 分钟）', value: onlineStats?.cardOnlineCount, unit: '张' },
    { label: '今日卡密登录', value: todayStats?.cardLoginToday, unit: '次' },
    { label: '今日首次激活', value: todayStats?.cardFirstActivatedToday, unit: '张' },
    { label: '7 日卡密登录', value: overview?.cardLogin7d, unit: '次' },

  ];
  const resources = [
    { label: '应用列表', menu: 'app_list_page', value: overview?.appCount, icon: <AppstoreOutlined /> },
    { label: '终端用户', menu: 'app_user_management', value: overview?.appUserTotal, icon: <TeamOutlined /> },
    { label: '卡密管理', menu: 'license_management', value: overview?.licenseTotal, icon: <KeyOutlined /> },
  ];
  const menuCodes = new Set(userInfo?.menus?.flatMap(menu => [menu, ...(menu.children ?? [])])
    .map(menu => menu.menuCode.toLowerCase()));
  const quickActions = [
    { label: '系统用户', menu: 'user_management', icon: <TeamOutlined />, adminOnly: true },
    { label: '角色管理', menu: 'role_management', icon: <LockOutlined />, adminOnly: true },
    { label: '系统信息', menu: 'system_config', icon: <SettingOutlined />, adminOnly: true },
    { label: '个人信息', menu: 'profile', icon: <UserOutlined />, adminOnly: false },
  ];

  function activityList(activities: ActivityLog[], loading: boolean) {
    if (loading) return <Skeleton paragraph={{ rows: 2 }} />;
    if (!activities.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无活动记录" />;
    return (
      <ul className="cg-activity-list">
        {activities.map(activity => {
          const { id, username, actionDescription, createdTime, importanceLevel, isRead } = activity;
          const badge = getImportanceBadge(importanceLevel);
          const unread = !isRead && needReadStatus(importanceLevel);
          const success = activity.status === 'SUCCESS';
          return (
            <li key={id} className={showImportantBadge(importanceLevel, isRead) ? 'is-important' : undefined}>
              <div className="cg-activity-subject">
                <strong>{username}</strong> {actionDescription}
                {unread && <Tag color="blue">未读</Tag>}
              </div>
              <div className="cg-activity-meta">
                <time dateTime={createdTime} title={new Date(createdTime).toLocaleString()}>{formatRelativeTime(createdTime)}</time>
                <Tag color={badge.color}>重要度：{badge.text}</Tag>
                <span className={success ? 'is-success' : 'is-failed'}>{success ? '成功' : '失败'}</span>
                {unread && <Button type="link" size="small" onClick={() => handleMarkAsRead(id)}>标记已读</Button>}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  const markAllButton = (
    <Button type="link" size="small" loading={markingAllActivitiesRead} onClick={handleMarkAllAsRead}>
      一键已读
    </Button>
  );

  const showOwnedStats = admin || myAgents.length === 0 || (overview?.appCount ?? 0) > 0;
  const visibleQuickActions = quickActions.filter(action => (!action.adminOnly || admin) && menuCodes.has(action.menu));

  const userPanel = (
    <section className="cg-panel cg-overview-trend">
          <header><h2>终端用户统计</h2><span>近 7 天</span></header>
          <dl aria-label="终端用户指标" className="cg-metrics" aria-busy={loadingOverview}>
        {metrics.map(({ label, value, unit, icon }) => (
          <div key={label}>
            <dt>{icon}{label}</dt>
            <dd>{count(value)}<small>{unit}</small></dd>
          </div>
        ))}
      </dl>
          {trend7d.length > 0 ? <RegistrationTrend data={trend7d} mobile={isMobile} /> : (
            <div className={loadingOverview ? "cg-trend-placeholder" : "cg-trend-empty"}>
              {loadingOverview ? <Skeleton paragraph={{ rows: 4 }} /> : (
                <p>暂无趋势数据</p>
              )}
            </div>
          )}
        </section>
  );
  const cardPanel = (
    <section className="cg-panel cg-card-overview">
        <header><h2>卡密统计</h2><span>按所选应用范围统计</span></header>
        <dl className="cg-metrics">
          {summary.map(({ label, value, unit }) => (
            <div key={label}><dt>{label}</dt><dd>{count(value)}<small>{unit}</small></dd></div>
          ))}
        </dl>
        <dl className="cg-card-inventory">
          {[
            ['卡密总数', overview?.licenseTotal],
            ['未激活', overview?.licenseUnused],
            ['已激活且有效', overview?.licenseActive],
            ['已到期', overview?.licenseExpired],
            ['已禁用', overview?.licenseDisabled],
            ['已兑换', overview?.licenseRedeemed],
          ].map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{count(typeof value === 'number' ? value : undefined)}</dd></div>
          ))}
        </dl>
        <h3>近 7 天卡密登录</h3>
        {trend7d.length > 0 ? <CardLoginTrend data={trend7d} /> : loadingOverview ? <Skeleton /> : <p className="cg-trend-empty">暂无登录趋势</p>}
      </section>
  );

  return (
    <div className="cg-overview">
      <header className="cg-overview-heading">
        <div>
          <h1>业务概览</h1>
          <Tooltip trigger={['hover', 'focus', 'click']} title={
            <>
              按所选应用范围统计。终端登录按 WebSocket 登录次数统计，卡密登录含免费登录。<br />
              在线用户包括实时在线或最近 5 分钟通过 HTTP 登录的用户，同一账号只计一次。近期活跃卡密指最近 5 分钟内使用过的卡密。
            </>
          }>
            <Button type="text" size="small" icon={<InfoCircleOutlined />} aria-label="查看统计口径" />
          </Tooltip>
        </div>
        <div>
          {admin && <>
            <Segmented options={['个人', '全部']} value={scope.all ? '全部' : '个人'}
              onChange={value => setScope({ all: value === '全部' })} />
            <Select aria-label="选择应用" placeholder="选择应用" allowClear showSearch optionFilterProp="label"
              style={{ width: 185 }} value={scope.appId} options={apps}
              onChange={appId => setScope({ all: appId !== undefined || scope.all, appId })} />
          </>}
          {failed ? <span role="status">部分数据未更新</span> : updatedAt && (
            <time dateTime={updatedAt.toISOString()}>{updatedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 更新</time>
          )}
          <Button aria-label="刷新概览" icon={<ReloadOutlined />} loading={loadingOverview} onClick={() => setRefresh(v => v + 1)} type="text" title="刷新概览" />
        </div>
      </header>
      {(myAgents.length > 0 || agentLoadFailed) && <section className="cg-panel agent-summary" aria-labelledby="agent-summary-title">
        <h2 id="agent-summary-title">我的代理</h2>
        {agentLoadFailed && <div className="agent-summary-error">
          <span role="status">代理余额未能更新</span>
          <Button onClick={() => setAgentRefresh(value => value + 1)}>重试</Button>
        </div>}
        {myAgents.length > 0 && <div className="agent-summary-labels" aria-hidden="true">
          <span>应用</span><span>卡种剩余额度</span><span>制卡余额</span><span />
        </div>}
        {myAgents.map(app => <div key={app.appId} className="agent-summary-row">
          <div className="agent-summary-app"><AppstoreOutlined aria-hidden="true" /><strong>{app.appName}</strong></div>
          <div className="agent-summary-quotas" aria-label="卡种剩余额度">
            {Object.entries(app.remaining).map(([type, remaining]) =>
              <span key={type}>{quotaLabels[type] ?? type} {count(remaining)} 张</span>)}
            {Object.keys(app.remaining).length === 0 && <span>未配置额度</span>}
          </div>
          <div className="agent-summary-balance" aria-label="制卡余额"><small>制卡余额</small><strong>{balanceFormat.format(app.balance ?? 0)}</strong></div>
          <div className="agent-summary-actions"><Button type="link" onClick={() => { setLedgerPage(1); setLedgerApp(app); }}>我的流水</Button>
          {app.canCreate && menuCodes.has('license_management') &&
            <Link viewTransition={!window.matchMedia('(prefers-reduced-motion: reduce)').matches} className="agent-summary-action" aria-label={`去制卡：${app.appName}`} to={`/applications/licenses?appId=${app.appId}`}>
              <KeyOutlined aria-hidden="true" />去制卡
            </Link>}</div>
        </div>)}
      </section>}
      {showOwnedStats && <div className="cg-overview-columns">
        <div className="cg-stat-panels">
          {(overview?.licenseTotal ?? 0) > (overview?.appUserTotal ?? 0)
            ? <>{cardPanel}{userPanel}</> : <>{userPanel}{cardPanel}</>}
        </div>
        <aside className="cg-panel cg-overview-links">
          <h2>{scope.all ? '全部应用' : '我的应用'}</h2>
          <div className="cg-resource-list">
            {resources.map(({ label, value, menu, icon }) => {
              const contents = <>{icon}{label}<strong>{count(value)}</strong></>;
              return menuCodes.has(menu) ? (
                <button key={menu} onClick={() => setSelectedMenu(menu)}>{contents}<RightOutlined /></button>
              ) : <div key={menu}>{contents}</div>;
            })}
          </div>
          {visibleQuickActions.length > 0 && <>
          <h2>快捷操作</h2>
          <div className="cg-quick-actions">
            {visibleQuickActions.map(({ label, menu, icon }) => (
              <button key={menu} onClick={() => setSelectedMenu(menu)}>{icon}{label}</button>
            ))}
          </div>
          </>}
          <div className="cg-account-info">
            {userInfo?.login && <span>@{userInfo.login} {userInfo.roles?.map(role => role.roleName).join('、')}</span>}
            {admin && typeof todayStats?.platformLoginToday === 'number' && (
              <span>今日全站后台登录 {count(todayStats.platformLoginToday)} 次</span>
            )}
          </div>
        </aside>
      </div>}
      <section className="cg-panel cg-activities">
        <header>
          <h2>最近活动</h2>
          <div>{markAllButton}<Button type="link" size="small" onClick={handleShowAllActivities}>查看全部</Button></div>
        </header>
        {activityList(recentActivities, loadingActivities && !recentActivities.length)}
      </section>
      {showOwnedStats && <LoginAccessPanel key={JSON.stringify(scope)} scope={scope} isMobile={isMobile} />}
      <Modal open={!!ledgerApp} title={ledgerApp ? ledgerApp.appName + ' · 我的流水' : '我的流水'}
        onCancel={() => setLedgerApp(undefined)} footer={null}>
        {ledgerFailed ? <p role="status">流水加载失败 <Button onClick={() => setLedgerRetry(value => value + 1)}>重试</Button></p>
          : !ledgerResult ? <Skeleton active /> : ledgerResult.records.length === 0 ? <Empty description="暂无流水" /> : <>
            <ul className="cg-activity-list">
              {ledgerResult.records.map(entry => <li key={entry.id}>
                <div className="cg-activity-subject">
                  <strong>{entry.action === 'ISSUE' ? '制卡扣款' : entry.action === 'CREDIT' ? '分配金额' : '调减余额'}</strong>
                  <strong>{entry.amount > 0 ? '+' : ''}{balanceFormat.format(entry.amount)}</strong>
                </div>
                <div className="cg-activity-meta">
                  <span>{entry.createdAt?.replace('T', ' ')}</span>
                  <span>余额 {balanceFormat.format(entry.balance)}</span>
                  {entry.keyType && <span>{quotaLabels[entry.keyType] ?? entry.keyType} {entry.quantity} 张</span>}
                </div>
              </li>)}
            </ul>
            <Pagination current={ledgerPage} pageSize={10} total={ledgerResult.total} showSizeChanger={false} onChange={setLedgerPage} />
          </>}
      </Modal>
      <Modal
        title={<div className="cg-activity-title">全部活动{markAllButton}</div>}
        open={allActivitiesVisible}
        onCancel={() => setAllActivitiesVisible(false)}
        width={isMobile ? '95vw' : 760}
        styles={{ body: { maxHeight: '62vh', overflowY: 'auto', scrollbarWidth: 'thin' } }}
        footer={
          <Pagination
            current={currentPage} pageSize={pageSize} total={total} onChange={handlePageChange}
            showSizeChanger={!isMobile} showTotal={isMobile ? undefined : total => `共 ${total} 条`}
            pageSizeOptions={['10', '20', '50', '100']} size="small" simple={isMobile}
          />
        }
      >
        {activityList(allActivities, loadingAllActivities)}
      </Modal>
    </div>
  );
};

export default DashboardContent;
