import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';

export interface UniversalLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to?: string | null;
  href?: string | null;
  replace?: boolean;
  children?: ReactNode;
}

const EXTERNAL_SCHEME_REGEX = /^(?:https?:|mailto:|tel:|\/\/)/i;

export function UniversalLink({
  to,
  href,
  replace,
  target,
  rel,
  children,
  ...rest
}: UniversalLinkProps) {
  const destination = String(to || href || '#').trim() || '#';
  const isExternal = EXTERNAL_SCHEME_REGEX.test(destination) || target === '_blank';
  const safeRel = target === '_blank' ? rel || 'noopener noreferrer' : rel;

  if (!isExternal && destination.startsWith('/')) {
    return (
      <Link to={destination} replace={replace} target={target} rel={safeRel} {...rest}>
        {children}
      </Link>
    );
  }

  return (
    <a href={destination} target={target} rel={safeRel} {...rest}>
      {children}
    </a>
  );
}
