import type { ReactNode } from 'react';
import { Badge, Button, Checkbox, Drawer, Dropdown, Empty, Input } from 'antd';
import { DownOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons';
import './ManagementList.css';

export function ListHeading({ title, total, children }: { title: string; total?: number; children: ReactNode }) {
  return <header className="list-heading"><h1>{title}</h1>{total != null && <span className="list-count">共 {total} 条</span>}
    <div className="list-actions">{children}</div></header>;
}

export function ListSearch({ placeholder, value, onChange, onSearch, onFilter, count, children }: {
  placeholder: string; value: string; onChange: (value: string) => void; onSearch: (value: string) => void;
  onFilter: () => void; count: number; children?: ReactNode;
}) {
  return <div className="list-search">
    <Input aria-label={placeholder} placeholder={placeholder} allowClear value={value} onChange={e => onChange(e.target.value)}
      onClear={() => onSearch('')} onPressEnter={() => onSearch(value)}
      suffix={<button type="button" aria-label="搜索" className="list-search-submit" onClick={() => onSearch(value)}><SearchOutlined /></button>} />
    {children}
    <Badge count={count} size="small"><Button icon={<FilterOutlined />} onClick={onFilter}>筛选</Button></Badge>
  </div>;
}

export function ListFilters({ open, onClose, onReset, onQuery, children }: {
  open: boolean; onClose: () => void; onReset: () => void; onQuery: () => void; children: ReactNode;
}) {
  return <Drawer title="筛选条件" width="min(100vw, 448px)" open={open} onClose={onClose}
    footer={<div className="list-actions"><Button onClick={onReset}>重置</Button><Button type="primary" onClick={onQuery}>查询</Button></div>}>
    {children}
  </Drawer>;
}

export function SelectionBar({ ids, selected, onChange, options, onAction, children }: {
  ids: number[]; selected: React.Key[]; onChange: (keys: React.Key[]) => void;
  options: { label: string; value: string }[]; onAction: (action: string) => void; children?: ReactNode;
}) {
  const keys = new Set(selected);
  const count = ids.filter(id => keys.has(id)).length;
  return <div className="selection-bar">
    <Checkbox aria-label="全选本页" checked={!!ids.length && count === ids.length} disabled={!ids.length}
      indeterminate={count > 0 && count < ids.length} onChange={event => {
        onChange(event.target.checked ? [...new Set([...selected, ...ids])] : selected.filter(id => !ids.includes(Number(id))));
      }}>全选本页</Checkbox>
    {children}
    <div className={`selection-tools${selected.length ? ' is-selected' : ''}`}>
      <span aria-live="polite">已选 {selected.length} 条</span>
      {selected.length > 0 && <>
        <Button type="link" onClick={() => onChange([])}>清空选择</Button>
        <Dropdown trigger={['click']} menu={{ items: options.map(o => ({ key: o.value, label: o.label, danger: o.value.includes('delete') })), onClick: ({ key }) => onAction(key) }}>
          <Button type="primary">批量操作 <DownOutlined /></Button>
        </Dropdown>
      </>}
    </div>
  </div>;
}

export function ListEmpty({ filtered, label, onReset, onCreate }: { filtered: boolean; label: string; onReset: () => void; onCreate: () => void }) {
  return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? `没有符合条件的${label}` : `暂无${label}`}>
    <Button onClick={filtered ? onReset : onCreate}>{filtered ? '清除筛选' : `创建${label}`}</Button>
  </Empty>;
}
