/**
 * 首页：进入当前项目的根路径时，打开用户能看到的第一个菜单页面。
 * 一个菜单都看不到（没有任何权限点）时显示提示，而不是空白页。
 */
import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBasename } from 'react-admin';
import { Spin } from '@arco-design/web-react';
import { useTenantOptional } from '../context/TenantContext.tsx';
import { firstVisiblePath } from '../navigation.tsx';
import { NothingHere } from '../arco/pages/common.tsx';

const AutoMenuNavigator: React.FC = () => {
  const navigate = useNavigate();
  const basename = useBasename();
  const tenant = useTenantOptional();
  const ready = !!tenant && !tenant.loading && !!tenant.me;
  const first = ready ? firstVisiblePath({ can: tenant!.can, isModuleEnabled: tenant!.isModuleEnabled }) : null;

  useEffect(() => {
    if (first) navigate(`${basename}${first}`, { replace: true });
  }, [first, basename, navigate]);

  if (ready && !first) return <NothingHere />;
  return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}><Spin /></div>;
};

export default AutoMenuNavigator;
