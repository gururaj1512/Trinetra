import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import type { Permission } from '../../lib/api';
import { ROLE_HOME, ROLE_NAMES } from '../../lib/labels';
import { useSession } from '../../lib/session';
import { Button, Empty, Loading, Page } from '../ui';

/** Hides a page from people who may not use it. The server checks every request again. */
export default function Guard({ needs, children }: { needs?: Permission; children: ReactNode }) {
  const { user, ready, can } = useSession();
  const { pathname, search } = useLocation();
  if (!ready) return <Page title="One moment"><Loading /></Page>;
  if (!user) return <Navigate to="/login" state={{ from: pathname + search }} replace />;
  if (user.must_change_password && pathname !== '/account') return <Navigate to="/account?tab=security" replace />;
  if (needs && !can(needs)) {
    return (
      <Page title="Not part of your role">
        <Empty icon={Lock} title={`This page is not open to the role “${ROLE_NAMES[user.role]}”`}
          action={<Button asChild><Link to={ROLE_HOME[user.role]}>Go to my page</Link></Button>}>
          An administrator can change your role under People and roles.
        </Empty>
      </Page>);
  }
  return children;
}
