import React from 'react';
import { Link } from 'react-router-dom';
import { isMainProdDomain, resolveAppHref } from '../lib/domains';

interface AppLinkProps {
  to: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Links from the public marketing site into the STRATA Trading Studio.
 * On `stratadex.site`, navigates to `https://app.stratadex.site/...`.
 * On localhost / preview deployments, keeps client-side `/app/...` routing.
 */
export function AppLink({ to, className, children }: AppLinkProps) {
  if (isMainProdDomain()) {
    return (
      <a href={resolveAppHref(to)} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={className}>
      {children}
    </Link>
  );
}
