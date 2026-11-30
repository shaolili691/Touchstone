import React, { useCallback, useState } from 'react';
import { useTranslate } from 'react-admin';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Input, Message, Modal, Spin, Tag } from '@arco-design/web-react';
import { IconPlus } from '@arco-design/web-react/icon';
import { useTenant, useTenantOptional } from '../../context/TenantContext.tsx';

/** White card with a header row (title on the left, actions on the right). MeterSphere MsCard. */
export const MsCard = ({ title, subtitle, extra, children, full, className, style, bodyStyle, testId }: {
  title?: React.ReactNode; subtitle?: React.ReactNode; extra?: React.ReactNode; children?: React.ReactNode; full?: boolean;
  className?: string; style?: React.CSSProperties; bodyStyle?: React.CSSProperties; testId?: string;
}) => (
  <div className={`ms-card${full ? ' ms-card-full' : ''}${className ? ` ${className}` : ''}`} style={style} data-testid={testId}>
    {(title || extra) && (
      <div className="ms-card-header">
        <div>
          {title && <div className="ms-card-title">{title}</div>}
          {subtitle && <div className="ms-card-subtitle">{subtitle}</div>}
        </div>
        {extra && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{extra}</div>}
      </div>
    )}
    <div style={bodyStyle}>{children}</div>
  </div>
);

export const Loading = () => <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>;

/** Runs an API call, shows a toast with the outcome, then calls `after`. Resolves to whether it succeeded. */
export const useRun = (after?: () => void) => {
  const translate = useTranslate();
  return useCallback(async (fn: () => Promise<any>, okKey: string | null = 'common.saved') => {
    try {
      await fn();
      if (okKey) Message.success(translate(okKey));
      after?.();
      return true;
    } catch (e: any) {
      Message.error(e?.message || translate('common.requestFailed'));
      return false;
    }
  }, [after, translate]);
};

export type GroupRef = { id: number; name: string; code?: string | null };

/** Built-in groups are named by code in the language files; custom groups show the name the user gave them. */
export const useGroupName = () => {
  const translate = useTranslate();
  return useCallback((g: GroupRef) => (g.code ? translate(`group.${g.code}`, { _: g.name }) : g.name), [translate]);
};

/** Up to `max` tags, then "+N" with the rest in a tooltip-like title. */
export const TagList = ({ items, max = 2 }: { items: string[]; max?: number }) => {
  if (!items.length) return <span style={{ color: 'var(--color-text-4)' }}>-</span>;
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
      {items.slice(0, max).map((x) => <Tag key={x} className="ms-tag-gray" size="small">{x}</Tag>)}
      {items.length > max && <Tag size="small" className="ms-tag-gray" title={items.slice(max).join(', ')}>+{items.length - max}</Tag>}
    </span>
  );
};

/** Enabled / disabled / pending deletion. */
export const StateTag = ({ row }: { row: { enabled?: boolean; isActive?: boolean; deletedAt?: string | null } }) => {
  const translate = useTranslate();
  if (row.deletedAt) return <Tag color="red" size="small">{translate('platform.state.pendingDelete')}</Tag>;
  const on = row.enabled ?? row.isActive;
  return on ? <Tag color="green" size="small">{translate('platform.state.enabled')}</Tag> : <Tag size="small" className="ms-tag-gray">{translate('platform.state.disabled')}</Tag>;
};

/** Delete confirmation that requires typing the name (organizations, projects). */
export const confirmByName = (opts: { title: string; body: string; name: string; okText: string; placeholder: string; onOk: (typed: string) => Promise<boolean | void> }) => {
  let typed = '';
  Modal.confirm({
    title: opts.title,
    icon: null,
    content: (
      <div>
        <div style={{ marginBottom: 12, color: 'var(--color-text-2)' }}>{opts.body}</div>
        <Input placeholder={opts.placeholder} onChange={(v) => { typed = v; }} />
      </div>
    ),
    okText: opts.okText,
    okButtonProps: { status: 'danger' },
    onOk: async () => {
      if (typed !== opts.name) { Message.warning(opts.placeholder); throw new Error('mismatch'); }
      const ok = await opts.onOk(typed);
      if (ok === false) throw new Error('failed');
    },
  });
};

/** Simple confirm dialog (danger). */
export const confirmDanger = (title: string, content: React.ReactNode, okText: string, onOk: () => Promise<any>) =>
  Modal.confirm({ title, content, okText, okButtonProps: { status: 'danger' }, onOk });

/** Shown instead of project pages when the organization has no project the user can open. */
export const NoProject = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const tenant = useTenant();
  const canCreate = tenant.can('org.project:add') && tenant.organizationId !== 0;
  return (
    <MsCard full>
      <Empty style={{ paddingTop: 120 }} description={
        <div>
          <div style={{ fontWeight: 500, fontSize: 16, color: 'var(--color-text-1)', marginBottom: 8 }}>{translate('platform.noProjectTitle')}</div>
          <div>{translate(canCreate ? 'platform.noProjectAdmin' : 'platform.noProjectMember')}</div>
          {canCreate && (
            <Button type="primary" icon={<IconPlus />} style={{ marginTop: 16 }} onClick={() => navigate(`${tenant.basename}/setting/organization/project?create=1`)}>
              {translate('platform.newProject')}
            </Button>
          )}
        </div>
      } />
    </MsCard>
  );
};

/** Nothing visible at all (no permission point anywhere). */
export const NothingHere = () => {
  const translate = useTranslate();
  return (
    <MsCard full>
      <Empty style={{ paddingTop: 120 }} description={
        <div>
          <div style={{ fontWeight: 500, fontSize: 16, color: 'var(--color-text-1)', marginBottom: 8 }}>{translate('platform.nothingTitle')}</div>
          <div>{translate('platform.nothingBody')}</div>
        </div>
      } />
    </MsCard>
  );
};

/** `can` that also works on pages opened for an organization/project other than the current one (system settings). */
export const useCanHere = () => {
  const tenant = useTenantOptional();
  return (permission: string) => !!tenant && tenant.can(permission);
};

export const useToggle = (initial = false): [boolean, () => void, (v: boolean) => void] => {
  const [v, setV] = useState(initial);
  return [v, () => setV((x) => !x), setV];
};
