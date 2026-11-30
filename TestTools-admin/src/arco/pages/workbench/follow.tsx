import React, { useEffect, useRef, useState } from 'react';
import { useTranslate } from 'react-admin';
import { Button, Message } from '@arco-design/web-react';
import { IconStar, IconStarFill } from '@arco-design/web-react/icon';
import { projectFetch } from '../../../services/api.ts';

export type FollowType = 'case' | 'review' | 'plan' | 'bug' | 'apiCase' | 'scenario';

/** Follow / unfollow (shows up in Workbench › My followed). */
export const FollowButton = ({ type, id, size = 'small' }: { type: FollowType; id: number; size?: 'mini' | 'small' | 'default' }) => {
  const translate = useTranslate();
  const [followed, setFollowed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    projectFetch<{ followed: boolean }>(`/follows/${type}/${id}`).then((r) => alive.current && setFollowed(r.followed)).catch(() => alive.current && setFollowed(null));
    return () => { alive.current = false; };
  }, [type, id]);
  if (followed === null) return null;
  return (
    <Button size={size} loading={busy} icon={followed ? <IconStarFill style={{ color: 'rgb(var(--warning-6))' }} /> : <IconStar />}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await projectFetch<{ followed: boolean }>(`/follows/${type}/${id}`, { method: 'POST' });
          setFollowed(r.followed);
          Message.success(translate(r.followed ? 'wb.followDone' : 'wb.unfollowDone'));
        } catch (e: any) { Message.error(e.message); } finally { setBusy(false); }
      }}>
      {translate(followed ? 'wb.followed' : 'wb.follow')}
    </Button>
  );
};
