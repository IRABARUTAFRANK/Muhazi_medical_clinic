import { Link } from '@tanstack/react-router'
import type { AriaAttributes, CSSProperties, ReactNode } from 'react'

interface StaffLinkProps {
  /** `/app`, `/app/dashboard`, `/app/visit` or `/app/patient` (with `search`) or `/app/<section>`. */
  to: string
  /** Search params: `{ encounter }` for the visit screen, `{ id }` for a patient file. */
  search?: { encounter: string; report?: boolean } | { id: string; tab?: string } | { tab?: string }
  className?: string
  style?: CSSProperties
  children: ReactNode
  'aria-current'?: AriaAttributes['aria-current']
  'aria-label'?: string
  title?: string
  onClick?: () => void
}

/** Typed router link for staff navigation targets stored as plain strings in sample data. */
export function StaffLink({ to, search, ...rest }: StaffLinkProps) {
  // exact: the router marks a link as the open page (aria-current) for every address under it,
  // and every staff page is under /app: Home would look open on all of them
  if (to === '/app') return <Link to="/app" activeOptions={{ exact: true }} {...rest} />
  if (to === '/app/dashboard') return <Link to="/app/dashboard" {...rest} />
  if (to === '/app/visit' && search && 'encounter' in search)
    return <Link to="/app/visit" search={search} {...rest} />
  if (to === '/app/vitals' && search && 'encounter' in search)
    return <Link to="/app/vitals" search={search} {...rest} />
  if (to === '/app/patient' && search && 'id' in search)
    return <Link to="/app/patient" search={search} {...rest} />
  // 0125: an employee's profile (`{ id }`; none: one's own)
  if (to === '/app/staff/profile') {
    const id = search && 'id' in search ? search.id : undefined
    return <Link to="/app/staff/profile" search={id ? { id } : {}} {...rest} />
  }
  if (to === '/app/stock') {
    // `{ tab }` opens a tab of the stock page (e.g. the pharmacy's "Receive stock")
    const tab = search && 'tab' in search && !('id' in search) ? search.tab : undefined
    return <Link to="/app/stock" search={(tab ? { tab } : {}) as { tab?: 'stock' }} {...rest} />
  }
  const section = to.replace(/^\/app\//, '')
  return <Link to="/app/$section" params={{ section }} activeOptions={{ exact: true }} {...rest} />
}
