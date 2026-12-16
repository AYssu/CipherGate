import React from 'react';
import { Alert, Avatar, Space, Typography } from 'antd';
import { sessionApi } from '../utils/sessionApi';

export default function PublicApplicationContext({ appId }: { appId: number | null }) {
  const [app,setApp] = React.useState<{ id: number; appName: string; iconUrl?: string } | null>(null);
  const [failed,setFailed] = React.useState(false);
  React.useEffect(() => {
    let current = true; setApp(null); setFailed(false);
    if (appId) sessionApi<{ id: number; appName: string; iconUrl?: string }>(`/api/public/app-user/self/application/${appId}`)
      .then(value=>{if(current)setApp(value);}).catch(()=>{if(current)setFailed(true);});
    return ()=>{current=false;};
  },[appId]);
  if(!appId)return null;
  if(failed)return <Alert type="warning" message="应用信息暂不可用，请核对访问链接" style={{marginBottom:16}}/>;
  return <Space style={{marginBottom:20,width:'100%'}}>
    <Avatar shape="square" src={app?.iconUrl && /^https:\/\//.test(app.iconUrl)?app.iconUrl:undefined}>{app?.appName?.slice(0,1)||'应'}</Avatar>
    <div><Typography.Text type="secondary">当前应用</Typography.Text><div><Typography.Text strong>{app?.appName||'加载应用信息…'}</Typography.Text></div></div>
  </Space>;
}
