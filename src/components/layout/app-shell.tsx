'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  LayoutDashboard,
  FileText,
  FileSpreadsheet,
  Users,
  CreditCard,
  Receipt,
  Building2,
  BarChart3,
  CalendarDays,
  CalendarCheck,
  Inbox,
  Landmark,
  Layers,
  ClipboardList,
  TrendingUp,
  Sparkles,
  Scale,
  UserCog,
  History,
  DatabaseBackup,
  FileMinus2,
  FilePlus2,
  Package,
  ShoppingCart,
  BookOpen,
  Settings,
  ShieldCheck,
  Globe,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Sun,
  Moon,
  Bell,
  LogOut,
  WifiOff,
  Check,
  Calendar,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { DxLogo } from './dx-logo';
import { Badge } from '@/components/ui/badge';
import type { ComplianceMode, ModuleKey, TenantRole } from '@/db/schema';

export interface ShellWorkspace {
  tenantId: string;
  slug: string;
  displayName: string;
  role: TenantRole;
  complianceMode: ComplianceMode;
}

export interface AppShellProps {
  user: {
    fullName: string;
    email: string;
    isPlatformAdmin: boolean;
    isShowcaseUser?: boolean;
    mfaEnabled: boolean;
  };
  activeTenant: {
    tenantId: string;
    displayName: string;
    role: TenantRole;
    complianceMode: ComplianceMode;
    fiscalYearCode: string;
  };
  enabledModules: ModuleKey[];
  workspaces: ShellWorkspace[];
  children: React.ReactNode;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: TenantRole[];
}

const SALES_NAV: NavItem[] = [
  { label: 'Invoices', href: '/invoices', icon: FileText, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { label: 'Quotations', href: '/quotations', icon: FileSpreadsheet, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { label: 'Customers', href: '/customers', icon: Users, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { label: 'Products & Services', href: '/catalog', icon: Package, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { label: 'Credit Notes', href: '/credit-notes', icon: FileMinus2, roles: ['OWNER', 'MANAGER'] },
  { label: 'Debit Notes', href: '/debit-notes', icon: FilePlus2, roles: ['OWNER', 'MANAGER'] },
];

const FINANCE_NAV: NavItem[] = [
  { label: 'Payments & Receipts', href: '/payments', icon: CreditCard, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { label: 'Purchases', href: '/purchases', icon: ShoppingCart, roles: ['OWNER', 'MANAGER'] },
  { label: 'Expenses', href: '/expenses', icon: Receipt, roles: ['OWNER', 'MANAGER'] },
  { label: 'Vendors', href: '/vendors', icon: Building2, roles: ['OWNER', 'MANAGER'] },
  { label: 'Daybook', href: '/daybook', icon: BookOpen, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
];

const REPORTS_NAV: NavItem[] = [
  { label: 'Financial Reports', href: '/reports', icon: BarChart3, roles: ['OWNER', 'MANAGER'] },
];

const VENUE_NAV: NavItem[] = [
  { label: 'Venue Overview', href: '/venue/overview', icon: LayoutDashboard, roles: ['OWNER', 'MANAGER', 'CASHIER'] },
  { label: 'Booking Calendar', href: '/venue/calendar', icon: CalendarDays },
  { label: 'Inquiries', href: '/venue/inquiries', icon: Inbox, roles: ['OWNER', 'MANAGER'] },
  { label: 'Bookings & Events', href: '/venue/bookings', icon: CalendarCheck },
  { label: 'Halls & Branches', href: '/venue/halls', icon: Landmark, roles: ['OWNER', 'MANAGER'] },
  { label: 'Menus & Packages', href: '/venue/packages', icon: Layers, roles: ['OWNER', 'MANAGER'] },
  { label: 'Add-ons & Services', href: '/venue/addons', icon: Sparkles, roles: ['OWNER', 'MANAGER'] },
  { label: 'Event Orders', href: '/venue/event-orders', icon: ClipboardList },
  { label: 'Event Settlement', href: '/venue/settlement', icon: Scale, roles: ['OWNER', 'MANAGER'] },
  { label: 'Event Profitability', href: '/venue/profitability', icon: TrendingUp, roles: ['OWNER', 'MANAGER'] },
  { label: 'Website Management', href: '/venue/website', icon: Globe, roles: ['OWNER', 'MANAGER'] },
];

const ADMIN_NAV: NavItem[] = [
  { label: 'Users & Permissions', href: '/settings/users', icon: UserCog, roles: ['OWNER'] },
  { label: 'Audit Logs', href: '/settings/audit-logs', icon: History, roles: ['OWNER', 'MANAGER'] },
  { label: 'Backup & Recovery', href: '/settings/backups', icon: DatabaseBackup, roles: ['OWNER'] },
  { label: 'Business Settings', href: '/settings/business', icon: Settings, roles: ['OWNER'] },
];

const ROLE_LABELS: Record<TenantRole, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  CASHIER: 'Cashier',
  KITCHEN_EVENT_STAFF: 'Kitchen / Event',
};

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getBreadcrumbs(pathname: string): string[] {
  if (pathname === '/') return ['Workspace', 'Overview'];
  const map: Record<string, string[]> = {
    '/invoices': ['Sales', 'Invoices'],
    '/invoices/new': ['Sales', 'Invoices', 'New invoice'],
    '/quotations': ['Sales', 'Quotations'],
    '/customers': ['Sales', 'Customers'],
    '/catalog': ['Sales', 'Products & Services'],
    '/credit-notes': ['Sales', 'Credit Notes'],
    '/debit-notes': ['Sales', 'Debit Notes'],
    '/payments': ['Finance', 'Payments & Receipts'],
    '/purchases': ['Finance', 'Purchases'],
    '/expenses': ['Finance', 'Expenses'],
    '/vendors': ['Finance', 'Vendors'],
    '/daybook': ['Finance', 'Daybook'],
    '/reports': ['Reports', 'Financial Reports'],
    '/venue/overview': ['Venue Management', 'Overview'],
    '/venue/calendar': ['Venue Management', 'Booking Calendar'],
    '/venue/bookings': ['Venue Management', 'Bookings & Events'],
    '/venue/inquiries': ['Venue Management', 'Inquiries (CRM)'],
    '/venue/halls': ['Venue Management', 'Halls & Branches'],
    '/venue/packages': ['Venue Management', 'Menus & Packages'],
    '/venue/addons': ['Venue Management', 'Add-ons & Services'],
    '/venue/event-orders': ['Venue Management', 'Banquet Event Orders'],
    '/venue/settlement': ['Venue Management', 'Event Settlement'],
    '/venue/profitability': ['Venue Management', 'Event Profitability'],
    '/settings/business': ['Administration', 'Business Settings'],
    '/settings/users': ['Administration', 'Users & Permissions'],
    '/settings/audit-logs': ['Administration', 'Audit Logs'],
    '/settings/backups': ['Administration', 'Backup & Recovery'],
    '/settings/security': ['Account', 'Security & MFA'],
  };
  return map[pathname] ?? ['Workspace'];
}

export function AppShell({
  user,
  activeTenant,
  enabledModules,
  workspaces,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [switcherOpen, setSwitcherOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [notifications, setNotifications] = React.useState<
    Array<{ id: string; title: string; message: string; href: string | null; severity: string; readAt: string | null }>
  >([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [switching, setSwitching] = React.useState(false);

  const loadNotifications = React.useCallback(async () => {
    try {
      const res = await fetch('/api/notifications');
      if (res.ok) {
        const json = (await res.json()) as {
          unreadCount: number;
          notifications: typeof notifications;
        };
        setNotifications(json.notifications);
        setUnreadCount(json.unreadCount);
      }
    } catch {
      // non-fatal
    }
  }, []);

  React.useEffect(() => {
    if (notifOpen) void loadNotifications();
  }, [notifOpen, loadNotifications]);
  const [isOnline, setIsOnline] = React.useState(true);
  const [openGroups, setOpenGroups] = React.useState({
    sales: true,
    finance: true,
    reports: true,
    venue: true,
    admin: true,
  });

  React.useEffect(() => {
    setIsOnline(navigator.onLine);
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const venueEnabled = enabledModules.includes('venue_banquet');
  const visibleSalesNav = SALES_NAV.filter(
    (item) => !item.roles || item.roles.includes(activeTenant.role),
  );
  const visibleFinanceNav = FINANCE_NAV.filter(
    (item) => !item.roles || item.roles.includes(activeTenant.role),
  );
  const visibleReportsNav = REPORTS_NAV.filter(
    (item) => !item.roles || item.roles.includes(activeTenant.role),
  );
  const visibleVenueNav = venueEnabled
    ? VENUE_NAV.filter((item) => !item.roles || item.roles.includes(activeTenant.role))
    : [];
  const visibleAdminNav = ADMIN_NAV.filter((item) => {
    if (user.isShowcaseUser && ['/settings/users', '/settings/audit-logs', '/settings/backups', '/settings/cbms'].includes(item.href)) {
      return false;
    }
    return !item.roles || item.roles.includes(activeTenant.role);
  });

  async function handleSwitchTenant(tenantId: string) {
    if (tenantId === activeTenant.tenantId) {
      setSwitcherOpen(false);
      return;
    }
    setSwitching(true);
    try {
      const res = await fetch('/api/workspace/switch-tenant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });
      if (res.ok) {
        setSwitcherOpen(false);
        router.push('/');
        router.refresh();
      }
    } finally {
      setSwitching(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const breadcrumbs = getBreadcrumbs(pathname);

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-[var(--dx-surface)]">
      {/* Brand header */}
      <div className={cn('flex h-14 items-center justify-between px-4', collapsed && !isMobile && 'justify-center px-2')}>
        <Link href="/" className="focus:outline-none">
          <DxLogo compact={collapsed && !isMobile} />
        </Link>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-[6px] p-1 text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)]"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Business Workspace Switcher */}
      {(!collapsed || isMobile) && (
        <div className="relative px-3 pb-3">
          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            disabled={switching}
            className="flex w-full items-center justify-between gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-2 py-2 text-left text-[12.5px] font-medium text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Building2 className="h-4 w-4 shrink-0 text-[var(--dx-text-secondary)]" />
              <span className="truncate">{activeTenant.displayName}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--dx-text-secondary)]" />
          </button>

          {switcherOpen && (
            <div className="absolute left-3 right-3 top-[calc(100%-6px)] z-40 rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-1 shadow-[0_6px_20px_rgba(23,43,64,0.10)]">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--dx-text-muted)]">
                Switch workspace
              </div>
              {workspaces.map((ws) => (
                <button
                  key={ws.tenantId}
                  type="button"
                  onClick={() => handleSwitchTenant(ws.tenantId)}
                  className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--dx-surface-muted)] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--dx-navy)]">{ws.displayName}</div>
                    <div className="text-[11px] text-[var(--dx-text-secondary)]">
                      {ROLE_LABELS[ws.role]}
                    </div>
                  </div>
                  {ws.tenantId === activeTenant.tenantId && (
                    <Check className="h-4 w-4 shrink-0 text-[var(--dx-brand)]" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-4">
        {/* Overview */}
        <div>
          <Link
            href="/"
            className={cn(
              'flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] font-medium transition-colors',
              pathname === '/'
                ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                : 'text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]',
              collapsed && !isMobile && 'justify-center px-2',
            )}
            title="Overview"
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">Overview</span>}
          </Link>
        </div>

        {/* Sales */}
        {visibleSalesNav.length > 0 && (
          <div>
            {(!collapsed || isMobile) && (
              <button
                type="button"
                onClick={() => setOpenGroups((g) => ({ ...g, sales: !g.sales }))}
                className="flex w-full items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] cursor-pointer"
              >
                <span>Sales</span>
                <ChevronDown
                  className={cn('h-3 w-3 transition-transform', !openGroups.sales && '-rotate-90')}
                />
              </button>
            )}
            {(openGroups.sales || (collapsed && !isMobile)) && (
              <div className="space-y-0.5">
                {visibleSalesNav.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                          : 'text-[var(--dx-navy)]/85 hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)]',
                        collapsed && !isMobile && 'justify-center px-2 py-2',
                      )}
                      title={item.label}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Finance */}
        {visibleFinanceNav.length > 0 && (
          <div>
            {(!collapsed || isMobile) && (
              <button
                type="button"
                onClick={() => setOpenGroups((g) => ({ ...g, finance: !g.finance }))}
                className="flex w-full items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] cursor-pointer"
              >
                <span>Finance</span>
                <ChevronDown
                  className={cn('h-3 w-3 transition-transform', !openGroups.finance && '-rotate-90')}
                />
              </button>
            )}
            {(openGroups.finance || (collapsed && !isMobile)) && (
              <div className="space-y-0.5">
                {visibleFinanceNav.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                          : 'text-[var(--dx-navy)]/85 hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)]',
                        collapsed && !isMobile && 'justify-center px-2 py-2',
                      )}
                      title={item.label}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Reports */}
        {visibleReportsNav.length > 0 && (
          <div>
            {(!collapsed || isMobile) && (
              <button
                type="button"
                onClick={() => setOpenGroups((g) => ({ ...g, reports: !g.reports }))}
                className="flex w-full items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] cursor-pointer"
              >
                <span>Reports</span>
                <ChevronDown
                  className={cn('h-3 w-3 transition-transform', !openGroups.reports && '-rotate-90')}
                />
              </button>
            )}
            {(openGroups.reports || (collapsed && !isMobile)) && (
              <div className="space-y-0.5">
                {visibleReportsNav.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                          : 'text-[var(--dx-navy)]/85 hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)]',
                        collapsed && !isMobile && 'justify-center px-2 py-2',
                      )}
                      title={item.label}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Conditional Venue Management Module */}
        {venueEnabled && visibleVenueNav.length > 0 && (
          <div>
            {(!collapsed || isMobile) && (
              <button
                type="button"
                onClick={() => setOpenGroups((g) => ({ ...g, venue: !g.venue }))}
                className="flex w-full items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] cursor-pointer"
              >
                <span>Venue Management</span>
                <ChevronDown
                  className={cn('h-3 w-3 transition-transform', !openGroups.venue && '-rotate-90')}
                />
              </button>
            )}
            {(openGroups.venue || (collapsed && !isMobile)) && (
              <div className="space-y-0.5">
                {visibleVenueNav.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                          : 'text-[var(--dx-navy)]/85 hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)]',
                        collapsed && !isMobile && 'justify-center px-2 py-2',
                      )}
                      title={item.label}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Administration */}
        {visibleAdminNav.length > 0 && (
          <div>
            {(!collapsed || isMobile) && (
              <button
                type="button"
                onClick={() => setOpenGroups((g) => ({ ...g, admin: !g.admin }))}
                className="flex w-full items-center justify-between px-2.5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] cursor-pointer"
              >
                <span>Administration</span>
                <ChevronDown
                  className={cn('h-3 w-3 transition-transform', !openGroups.admin && '-rotate-90')}
                />
              </button>
            )}
            {(openGroups.admin || (collapsed && !isMobile)) && (
              <div className="space-y-0.5">
                {visibleAdminNav.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--dx-brand-soft)] text-[var(--dx-brand)]'
                          : 'text-[var(--dx-navy)]/85 hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)]',
                        collapsed && !isMobile && 'justify-center px-2 py-2',
                      )}
                      title={item.label}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Sidebar footer: Platform Admin shortcut (if admin) + Collapse toggle */}
      <div className="border-t border-[var(--dx-border)] p-2.5 space-y-1">
        {user.isPlatformAdmin && (
          <Link
            href="/platform-admin"
            className={cn(
              'flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)]',
              collapsed && !isMobile && 'justify-center px-2',
            )}
            title="Platform Admin"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            {(!collapsed || isMobile) && <span className="truncate">Platform Console</span>}
          </Link>
        )}
        {!isMobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={cn(
              'flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12px] text-[var(--dx-text-secondary)] hover:bg-[var(--dx-surface-muted)] hover:text-[var(--dx-navy)] cursor-pointer',
              collapsed && 'justify-center px-2',
            )}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Collapse sidebar</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-[var(--dx-bg)]">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden lg:flex shrink-0 flex-col border-r border-[var(--dx-border)] sticky top-0 h-screen transition-[width] duration-150',
          collapsed ? 'w-16' : 'w-[232px]',
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile / Tablet drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#172b40]/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-[256px] max-w-[82vw] flex-col border-r border-[var(--dx-border)]">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Offline Banner */}
        {!isOnline && (
          <div className="flex items-center gap-2 border-b border-[var(--dx-warn-border)] bg-[var(--dx-warn-soft)] px-4 py-2 text-[12.5px] font-medium text-[var(--dx-warn)]">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              You are offline. Official invoice issuance, payment finalization, and booking confirmations are paused until reconnected.
            </span>
          </div>
        )}

        {/* Top navigation bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[var(--dx-border)] bg-[var(--dx-surface)] px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-[6px] p-1.5 text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] truncate">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb}>
                  {idx > 0 && <span className="text-[var(--dx-text-muted)]">/</span>}
                  <span
                    className={cn(
                      'truncate',
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-[var(--dx-navy)]'
                        : 'text-[var(--dx-text-secondary)]',
                    )}
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] px-2.5 h-8 text-[12.5px] font-medium text-[var(--dx-navy)] tabular-nums">
              <Calendar className="h-3.5 w-3.5 text-[var(--dx-text-secondary)]" />
              <span>FY {activeTenant.fiscalYearCode}</span>
            </div>

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)] cursor-pointer"
              aria-label="Toggle color theme"
              title="Toggle light/dark theme"
            >
              <Sun className="h-4 w-4 dark:hidden" />
              <Moon className="h-4 w-4 hidden dark:block" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--dx-border)] bg-[var(--dx-surface)] text-[var(--dx-text-secondary)] hover:text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)] cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--dx-brand)] px-1 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 top-10 z-40 w-80 rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-3 shadow-[0_6px_20px_rgba(23,43,64,0.10)]">
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--dx-border)]">
                    <span className="text-[12.5px] font-semibold text-[var(--dx-navy)]">
                      Notifications
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch('/api/notifications', { method: 'POST' });
                          await loadNotifications();
                        }}
                        className="text-[11px] font-medium text-[var(--dx-brand)] hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-2 max-h-64 overflow-y-auto space-y-2">
                    {notifications.length === 0 ? (
                      <p className="text-[12px] text-[var(--dx-text-secondary)] leading-relaxed">
                        No pending operational alerts.
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <Link
                          key={n.id}
                          href={n.href ?? '#'}
                          onClick={() => setNotifOpen(false)}
                          className="block rounded-[6px] p-2 hover:bg-[var(--dx-surface-muted)]"
                        >
                          <div className="text-[12px] font-medium text-[var(--dx-navy)]">{n.title}</div>
                          <div className="text-[11px] text-[var(--dx-text-secondary)]">{n.message}</div>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-1.5 rounded-[6px] p-0.5 hover:bg-[var(--dx-surface-muted)] cursor-pointer"
                aria-label="User menu"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--dx-brand-soft)] text-[12px] font-semibold text-[var(--dx-brand)]">
                  {getInitials(user.fullName)}
                </span>
                <ChevronDown className="hidden sm:block h-3.5 w-3.5 text-[var(--dx-text-secondary)]" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-10 z-40 w-60 rounded-[8px] border border-[var(--dx-border)] bg-[var(--dx-surface)] p-1.5 shadow-[0_6px_20px_rgba(23,43,64,0.10)]">
                  <div className="border-b border-[var(--dx-border)] px-2.5 py-2">
                    <div className="truncate text-[13px] font-semibold text-[var(--dx-navy)]">
                      {user.fullName}
                    </div>
                    <div className="truncate text-[11.5px] text-[var(--dx-text-secondary)]">
                      {user.email}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <Badge tone="neutral">{ROLE_LABELS[activeTenant.role]}</Badge>
                      {user.mfaEnabled && <Badge tone="success">MFA On</Badge>}
                    </div>
                  </div>
                  <div className="pt-1 space-y-0.5">
                    <Link
                      href="/settings/security"
                      onClick={() => setProfileOpen(false)}
                      className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] text-[var(--dx-navy)] hover:bg-[var(--dx-surface-muted)]"
                    >
                      <ShieldCheck className="h-4 w-4 text-[var(--dx-text-secondary)]" />
                      <span>Security &amp; MFA</span>
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12.5px] text-[var(--dx-danger)] hover:bg-[var(--dx-danger-soft)] cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page body */}
        <main className="flex-1 p-4 lg:p-6 min-w-0">{children}</main>
      </div>
    </div>
  );
}
