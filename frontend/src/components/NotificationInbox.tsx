import { useState } from 'react';
import { Alert, Button, Drawer, Empty, Segmented, Skeleton } from 'antd';
import { CheckOutlined, ReloadOutlined } from '@ant-design/icons';
import type { SystemMessage } from '../services/messageService';
import { messageImportance } from '../utils/messagePresentation';
import './NotificationInbox.css';

function messageTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

export default function NotificationInbox({ open, mobile, messages, loading, error, markingAll, onClose, onRefresh, onReadAll, onOpen }: {
  open: boolean;
  mobile: boolean;
  messages: SystemMessage[];
  loading: boolean;
  error: string;
  markingAll: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onReadAll: () => void;
  onOpen: (message: SystemMessage) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const unread = messages.filter(item => !item.isRead);
  const visible = filter === 'unread' ? unread : messages;

  return <Drawer title="系统消息" placement={mobile ? 'bottom' : 'right'} open={open} onClose={onClose}
    width={mobile ? undefined : 420} height={mobile ? 'min(82dvh, 780px)' : undefined}
    rootClassName={`notification-inbox${mobile ? ' notification-inbox-mobile' : ''}`}
    styles={{ body: { padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' } }}>
    <div className="inbox-toolbar">
      <Segmented aria-label="消息筛选" value={filter} onChange={setFilter}
        options={[{ label: '全部', value: 'all' }, { label: '未读', value: 'unread' }]} />
      <div className="inbox-actions">
        <Button type="text" aria-label="全部已读" icon={<CheckOutlined aria-hidden />} loading={markingAll} disabled={loading || markingAll || !unread.length}
          onClick={onReadAll}>全部已读</Button>
        <Button type="text" icon={<ReloadOutlined spin={loading} />} aria-label="刷新消息" title="刷新消息"
          disabled={loading || markingAll} onClick={onRefresh} />
      </div>
    </div>
    <div className="inbox-scroll" aria-busy={loading}>
      {error && <Alert className="inbox-error" type="error" showIcon message={error}
        action={<Button size="small" aria-label="重试" onClick={onRefresh} disabled={loading || markingAll}>重试</Button>} />}
      {loading ? <div className="inbox-loading" role="status" aria-label="正在加载消息">
        {[0, 1, 2].map(item => <Skeleton key={item} active title paragraph={{ rows: 2 }} />)}
      </div> : visible.length ? <ul className="inbox-list" aria-label={filter === 'unread' ? '未读消息列表' : '消息列表'}>
        {visible.map(item => <li key={item.id}>
          <button type="button" className={`inbox-message${item.isRead ? '' : ' is-unread'}`} onClick={() => onOpen(item)}
            aria-labelledby={`inbox-title-${item.id}`} aria-describedby={`inbox-meta-${item.id}`}>
            <span className="inbox-message-heading">
              <span id={`inbox-title-${item.id}`} className="inbox-message-title">{item.title}</span>
              {!item.isRead && <span className="inbox-unread-dot" aria-label="未读" />}
            </span>
            <span className="inbox-preview">{item.content}</span>
            <span className="inbox-message-meta" id={`inbox-meta-${item.id}`}>
              <span className={`inbox-priority priority-${(item.importanceLevel || 'LOW').toLowerCase()}`}>{messageImportance(item.importanceLevel)}</span>
              <time dateTime={item.createdTime}>{messageTime(item.createdTime)}</time>
            </span>
          </button>
        </li>)}
      </ul> : !error && <Empty className="inbox-empty" image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={filter === 'unread' ? '当前列表暂无未读消息' : '暂无消息'} />}
    </div>
  </Drawer>;
}
