import React, { useRef, useMemo } from 'react'
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { 
  Tag,
  Users, 
  ShoppingCart, 
  BarChart3, 
  LogOut, 
  Menu,
  X,
  FileText,
  Shield,
  Clipboard,
  ShoppingBag,
  ClipboardList,
  Car,
  Bell,
  Settings as SettingsIcon,
  MapPin,
  DollarSign,
  Clock,
  Key,
  HelpCircle,
  ChevronDown,
  ChevronRight,
  Package,
  TruckIcon,
  UserCircle,
  FileBarChart,
  LayoutDashboard
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useCompanyData } from '../hooks/useCompanyData'
import { supabase } from '../lib/supabase'
import WeehenaLogo from '../assets/images/Weehena Logo(Ai) copy copy copy.png';
import { ChangePasswordModal } from './ChangePasswordModal';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import TransferAcceptanceNotification, { useTransferNotificationCount } from './TransferAcceptanceNotification'

interface NavItem {
  name: string
  href: string
  icon: React.ComponentType<{ className?: string }>
}

interface NavSection {
  title: string
  icon: React.ComponentType<{ className?: string }>
  items: NavItem[]
}

export const Layout: React.FC = () => {
  const { user, logout, isOnline } = useAuth()
  const { companyId } = useCompanyData()
  const location = useLocation()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = React.useState(false)
  const [incompleteOrdersCount, setIncompleteOrdersCount] = React.useState(0)
  const [showNotificationsDropdown, setShowNotificationsDropdown] = React.useState(false)
  const [notificationOrders, setNotificationOrders] = React.useState<any[]>([])
  const [companyName, setCompanyName] = React.useState<string>('')
  const [profileDropdownOpen, setProfileDropdownOpen] = React.useState(false)
  const [showChangePasswordModal, setShowChangePasswordModal] = React.useState(false);
  const [showForgotPasswordModal, setShowForgotPasswordModal] = React.useState(false);
  const [resetRequestsCount, setResetRequestsCount] = React.useState(0);
  const [expandedSections, setExpandedSections] = React.useState<{ [key: string]: boolean }>(() => {
    const saved = localStorage.getItem('expandedSections')
    return saved ? JSON.parse(saved) : {
      'Order Management': true,
      'Inventory Control': false,
      'Field Operations': false,
      'Customer Management': false,
      'Reporting & Insights': false,
      'Administration': false
    }
  })

  const pendingTransferCount = useTransferNotificationCount(user?.role === 'Sales Rep' ? user?.id : undefined)

  const profileDropdownRef = useRef<HTMLDivElement>(null)
  const notificationDropdownRef = useRef<HTMLDivElement>(null)

  const handleLogout = () => {
    logout()
    navigate('/')
  }

  React.useEffect(() => {
    if (companyId) {
      const fetchCompanyName = async () => {
        const { data, error } = await supabase
          .from('companies')
          .select('name')
          .eq('id', companyId)
          .maybeSingle()

        if (error) {
          console.error('Error fetching company name:', error)
        } else if (data) {
          setCompanyName(data.name)
        }
      }

      fetchCompanyName()
    }
  }, [companyId])

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(event.target as Node)) {
        setProfileDropdownOpen(false)
      }
      if (notificationDropdownRef.current && !notificationDropdownRef.current.contains(event.target as Node)) {
        setShowNotificationsDropdown(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  React.useEffect(() => {
    localStorage.setItem('expandedSections', JSON.stringify(expandedSections))
  }, [expandedSections])

  const userInitials = useMemo(() => {
    if (user?.first_name && user?.last_name) {
      return `${user.first_name.charAt(0)}${user.last_name.charAt(0)}`.toUpperCase()
    }
    return user?.username?.charAt(0).toUpperCase() || 'U'
  }, [user])

  const handleCloseSidebar = React.useCallback(() => {
    setSidebarOpen(false)
  }, [])

  React.useEffect(() => {
    if (user && user.role === 'Super Admin') {
      const fetchResetRequestsCount = async () => {
        const { count, error } = await supabase
          .from('password_reset_requests')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'pending');

        if (error) {
          console.error('Error fetching reset requests count:', error);
        } else {
          setResetRequestsCount(count || 0);
        }
      };

      fetchResetRequestsCount();

      const subscription = supabase
        .channel('password_reset_requests')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'password_reset_requests',
            filter: 'status=eq.pending',
          },
          (payload) => {
            console.log('Password reset request change:', payload);
            fetchResetRequestsCount();
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(subscription);
      };
    }
  }, [user]);

  const toggleSection = (sectionTitle: string) => {
    setExpandedSections(prev => ({
      ...prev,
      [sectionTitle]: !prev[sectionTitle]
    }))
  }

  const getNavigationSections = (): NavSection[] => {
    const sections: NavSection[] = []

    switch (user?.role) {
      case 'Super Admin':
        sections.push(
          {
            title: 'Order Management',
            icon: ShoppingCart,
            items: [
              { name: 'Sales Order Assignments', href: '/service', icon: ShoppingCart },
              { name: 'Sales Orders', href: '/sales-orders', icon: FileText },
              { name: 'On-Demand Order Assignments', href: '/assign-on-demand', icon: Clipboard },
              { name: 'On-Demand Orders', href: '/on-demand-orders', icon: Clipboard },
              { name: 'On-Demand Orders - Pending Payments', href: '/ongoing-on-demand-orders', icon: Clock },
            ]
          },
          {
            title: 'Inventory Control',
            icon: Package,
            items: [
              { name: 'Master Inventory', href: '/inventory', icon: ShoppingBag },
              { name: 'Product List', href: '/products', icon: ClipboardList },
              { name: 'Product Categories', href: '/categories', icon: Tag },
            ]
          },
          {
            title: 'Field Operations',
            icon: TruckIcon,
            items: [
              { name: 'Vehicle Management', href: '/vehicle-management', icon: Car },
            ]
          },
          {
            title: 'Customer Management',
            icon: UserCircle,
            items: [
              { name: 'Customers', href: '/customers', icon: Users },
              { name: 'Customer Areas', href: '/customer-areas', icon: MapPin },
            ]
          },
          {
            title: 'Reporting & Insights',
            icon: FileBarChart,
            items: [
              { name: 'Reports', href: '/reports', icon: BarChart3 },
              { name: 'Security Check Incomplete', href: '/security-incomplete-orders', icon: Shield },
            ]
          },
          {
            title: 'Administration',
            icon: SettingsIcon,
            items: [
              { name: 'Manage Users', href: '/user-management', icon: Shield },
              { name: 'Password Reset Requests', href: '/password-reset-requests', icon: Key },
              { name: 'System Settings', href: '/system-settings', icon: SettingsIcon },
            ]
          }
        )
        break

      case 'Admin':
        sections.push(
          {
            title: 'Order Management',
            icon: ShoppingCart,
            items: [
              { name: 'Sales Order Assignments', href: '/service', icon: ShoppingCart },
              { name: 'Sales Orders', href: '/sales-orders', icon: FileText },
              { name: 'On-Demand Order Assignments', href: '/assign-on-demand', icon: Clipboard },
              { name: 'On-Demand Orders', href: '/on-demand-orders', icon: Clipboard },
              { name: 'On-Demand Orders - Pending Payments', href: '/ongoing-on-demand-orders', icon: Clock },
            ]
          },
          {
            title: 'Inventory Control',
            icon: Package,
            items: [
              { name: 'Master Inventory', href: '/inventory', icon: ShoppingBag },
              { name: 'Product List', href: '/products', icon: ClipboardList },
              { name: 'Product Categories', href: '/categories', icon: Tag },
            ]
          },
          {
            title: 'Field Operations',
            icon: TruckIcon,
            items: [
              { name: 'Vehicle Management', href: '/vehicle-management', icon: Car },
            ]
          },
          {
            title: 'Customer Management',
            icon: UserCircle,
            items: [
              { name: 'Customers', href: '/customers', icon: Users },
              { name: 'Customer Areas', href: '/customer-areas', icon: MapPin },
            ]
          },
          {
            title: 'Reporting & Insights',
            icon: FileBarChart,
            items: [
              { name: 'Reports', href: '/reports', icon: BarChart3 },
              { name: 'Security Check Incomplete', href: '/security-incomplete-orders', icon: Shield },
            ]
          }
        )
        break

      case 'Order Manager':
        sections.push({
          title: 'Order Management',
          icon: ShoppingCart,
          items: [
            { name: 'Sales Orders', href: '/sales-orders', icon: FileText },
            { name: 'On-Demand Order Assignments', href: '/assign-on-demand', icon: Clipboard },
          ]
        })
        break

      case 'Sales Rep':
        sections.push(
          {
            title: 'Order Management',
            icon: ShoppingCart,
            items: [
              { name: 'Sales Orders', href: '/sales-orders', icon: FileText },
              { name: 'On-Demand Orders', href: '/on-demand-orders', icon: Clipboard },
              { name: 'On-Demand Orders - Pending Payments', href: '/ongoing-on-demand-orders', icon: Clock },
            ]
          },
          {
            title: 'Inventory Control',
            icon: Package,
            items: [
              { name: 'My Inventory', href: '/inventory', icon: ShoppingBag },
            ]
          },
          {
            title: 'Reporting & Insights',
            icon: FileBarChart,
            items: [
              { name: 'Reports', href: '/reports', icon: BarChart3 },
              { name: 'My Tax Invoices', href: '/my-tax-invoices', icon: FileText },
            ]
          }
        )
        break

      case 'Security Guard':
        sections.push({
          title: 'Order Management',
          icon: ShoppingCart,
          items: [
            { name: 'Sales Orders', href: '/sales-orders', icon: FileText },
            { name: 'On-Demand Order Assignments', href: '/assign-on-demand', icon: Clipboard },
          ]
        })
        break

      case 'Finance Admin':
        sections.push({
          title: 'Order Management',
          icon: ShoppingCart,
          items: [
            { name: 'Sales Orders', href: '/sales-orders', icon: FileText },
            { name: 'Payment Information', href: '/payment-information', icon: DollarSign },
          ]
        })
        break
    }

    return sections
  }

  React.useEffect(() => {
    if (user && (user.role === 'Super Admin' || user.role === 'Admin')) {
      const fetchCount = async () => {
        const { count, error } = await supabase
          .from('orders')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'Security Check Incomplete')

        if (error) {
          console.error('Error fetching incomplete orders count:', error)
        } else {
          setIncompleteOrdersCount(count || 0)
        }
      }

      fetchCount()

      const subscription = supabase
        .channel('security_check_incomplete_orders')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'orders',
            filter: 'status=eq.Security Check Incomplete',
          },
          (payload) => {
            console.log('Realtime change received:', payload)
            fetchCount()
          }
        )
        .subscribe()

      return () => {
        supabase.removeChannel(subscription)
      }
    }
  }, [user])

  const handleNotificationClick = async () => {
    setShowNotificationsDropdown(!showNotificationsDropdown)
    setProfileDropdownOpen(false)
    if (!showNotificationsDropdown && incompleteOrdersCount > 0) {
      const { data, error } = await supabase
        .from('orders')
        .select(`
          id,
          order_display_id,
          customers (name),
          assigned_user:users!orders_assigned_to_fkey (username)
        `)
        .eq('status', 'Security Check Incomplete')
        .order('created_at', { ascending: false })
        .limit(5)

      if (error) {
        console.error('Error fetching notification orders:', error)
      } else {
        setNotificationOrders(data || [])
      }
    }
  }

  const navigationSections = getNavigationSections()

  const getCurrentPageTitle = () => {
    for (const section of navigationSections) {
      const item = section.items.find(item => item.href === location.pathname)
      if (item) return item.name
    }
    return 'Dashboard'
  }

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Mobile menu button */}
      <div className="fixed top-4 left-4 z-50 md:hidden">
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="p-3 rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors shadow-lg"
        >
          {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {/* Sidebar */}
      <div className={`${
        sidebarOpen ? 'translate-x-0' : '-translate-x-full'
      } fixed inset-y-0 left-0 z-40 w-72 bg-white shadow-xl transform transition-transform duration-300 ease-in-out md:translate-x-0 md:static md:inset-0`}>
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="flex items-center justify-center h-20 px-6 bg-gradient-to-r from-red-600 to-red-700 text-white relative">
            <div className="flex flex-col items-center">
              <img src={WeehenaLogo} alt="Weehena Farm Logo" className="h-10 w-auto mb-1" />
              <h1 className="text-base font-bold text-center leading-tight tracking-wide">{companyName || 'Weehena Farms'}</h1>
            </div>
          </div>

          {/* Navigation */}
          <nav className="flex-1 px-3 py-6 space-y-1 overflow-y-auto scrollbar-thin">
            {navigationSections.map((section) => {
              const SectionIcon = section.icon
              const isExpanded = expandedSections[section.title]
              const hasActiveItem = section.items.some(item => location.pathname === item.href)

              return (
                <div key={section.title} className="mb-1">
                  {/* Section Header */}
                  <button
                    onClick={() => toggleSection(section.title)}
                    className={`w-full flex items-center justify-between px-4 py-3 text-sm font-semibold rounded-lg transition-all duration-200 ${
                      hasActiveItem
                        ? 'bg-red-50 text-red-700'
                        : 'text-gray-800 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center">
                      <SectionIcon className="w-5 h-5 mr-3" />
                      <span>{section.title}</span>
                    </div>
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </button>

                  {/* Section Items */}
                  {isExpanded && (
                    <div className="mt-1 ml-3 space-y-1">
                      {section.items.map((item) => {
                        const ItemIcon = item.icon
                        const isActive = location.pathname === item.href
                        return (
                          <Link
                            key={item.name}
                            to={item.href}
                            onClick={handleCloseSidebar}
                            className={`flex items-start px-4 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 ${
                              isActive
                                ? 'bg-red-100 text-red-700 border-l-4 border-red-600 shadow-sm'
                                : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 border-l-4 border-transparent'
                            }`}
                          >
                            <ItemIcon className="w-4 h-4 mr-3 flex-shrink-0 mt-0.5" />
                            <span className="leading-snug">{item.name}</span>
                          </Link>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="bg-white shadow-sm border-b">
          <div className="flex items-center justify-between px-6 py-4 relative">
            <div className="flex items-center space-x-4">
              <div className="hidden md:block">
                <h2 className="text-2xl font-bold text-gray-900 font-display">
                  {getCurrentPageTitle()}
                </h2>
              </div>
            </div>
            <div className="flex items-center space-x-4">
              {/* Notification Icon and Dropdown */}
              {(user?.role === 'Super Admin' || user?.role === 'Admin') && (
                <div className="relative" ref={notificationDropdownRef}>
                  <button
                    onClick={handleNotificationClick}
                    className="p-3 rounded-full text-gray-400 hover:text-gray-500 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-red-500 transition-all"
                  >
                    <Bell className="h-6 w-6" />
                    {incompleteOrdersCount > 0 && (
                      <span className="absolute top-0 right-0 inline-flex items-center justify-center px-2 py-1 text-xs font-bold leading-none text-red-100 bg-red-600 rounded-full">
                        {incompleteOrdersCount}
                      </span>
                    )}
                  </button>
                  {showNotificationsDropdown && (
                    <div className="origin-top-right absolute right-0 mt-2 w-full max-w-xs sm:w-80 rounded-lg shadow-lg bg-white ring-1 ring-black ring-opacity-5 z-50 max-h-[80vh] overflow-y-auto p-4">
                      <div className="py-1" role="menu" aria-orientation="vertical" aria-labelledby="user-menu">
                        <p className="block px-4 py-2 text-sm text-gray-700 font-semibold">Security Check Incomplete Orders</p>
                        {notificationOrders.length > 0 ? (
                          notificationOrders.map((order) => (
                            <a
                              key={order.id}
                              href={`/sales-orders?orderId=${order.id}`}
                              className="flex justify-between items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 rounded-md"
                              onClick={() => setShowNotificationsDropdown(false)}
                            >
                              <span>Order {order.order_display_id} - {order.customers?.name}</span>
                              <span className="text-xs text-gray-500">{order.assigned_user?.username}</span>
                            </a>
                          ))
                        ) : (
                          <p className="px-4 py-2 text-sm text-gray-500">No new incomplete orders.</p>
                        )}
                        <a href="/security-incomplete-orders" className="block px-4 py-2 text-sm text-red-600 hover:bg-gray-100 rounded-md border-t mt-1">View All Incomplete Orders</a>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Sales Rep Transfer Notifications */}
              {user?.role === 'Sales Rep' && (
                <div className="relative" ref={notificationDropdownRef}>
                  <button
                    onClick={() => setShowNotificationsDropdown(!showNotificationsDropdown)}
                    className="p-3 rounded-full text-gray-400 hover:text-gray-500 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-amber-500 transition-all"
                  >
                    <Bell className="h-6 w-6" />
                    {pendingTransferCount > 0 && (
                      <span className="absolute top-0 right-0 inline-flex items-center justify-center px-2 py-1 text-xs font-bold leading-none text-white bg-amber-500 rounded-full">
                        {pendingTransferCount}
                      </span>
                    )}
                  </button>
                  {showNotificationsDropdown && (
                    <div className="origin-top-right absolute right-0 mt-2 w-80 rounded-xl shadow-lg bg-white ring-1 ring-black ring-opacity-5 z-50 max-h-[80vh] overflow-y-auto">
                      <div className="px-4 py-3 border-b border-gray-100">
                        <p className="text-sm font-semibold text-gray-800">Transfer Requests</p>
                        <p className="text-xs text-gray-400 mt-0.5">Orders sent to you by other reps</p>
                      </div>
                      <div className="p-3">
                        <TransferAcceptanceNotification
                          userId={user.id}
                          onAccepted={() => {
                            setShowNotificationsDropdown(false)
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Profile Picture Circle and Dropdown */}
              <div className="relative" ref={profileDropdownRef}>
                <button
                  onClick={() => { setProfileDropdownOpen(!profileDropdownOpen); setShowNotificationsDropdown(false); }}
                  className="flex items-center justify-center w-11 h-11 rounded-full bg-red-600 text-white font-semibold text-sm uppercase focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500 transition-all hover:bg-red-700 shadow-md"
                  aria-label="User menu"
                  aria-haspopup="true"
                >
                  {userInitials}
                </button>

                {profileDropdownOpen && (
                  <div className="origin-top-right absolute right-0 mt-2 w-56 rounded-lg shadow-lg bg-white ring-1 ring-black ring-opacity-5 z-50">
                    <div className="py-1" role="menu" aria-orientation="vertical" aria-labelledby="user-menu">
                      <div className="block px-4 py-3 text-sm font-medium text-gray-900 border-b border-gray-100">
                        {user?.first_name} {user?.last_name}
                        <p className="text-xs text-gray-500 mt-1">{user?.role}</p>
                      </div>
                      
                      <button
                        onClick={() => {
                          setShowChangePasswordModal(true);
                          setProfileDropdownOpen(false);
                        }}
                        className="block w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                        role="menuitem"
                      >
                        <Key className="w-4 h-4 inline-block mr-3" />
                        Change Password
                      </button>

                      <button
                        onClick={() => {
                          setShowForgotPasswordModal(true);
                          setProfileDropdownOpen(false);
                        }}
                        className="block w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                        role="menuitem"
                      >
                        <HelpCircle className="w-4 h-4 inline-block mr-3" />
                        Forgot Password
                      </button>

                      <div className="border-t border-gray-100"></div>

                      {user?.role === 'Super Admin' && (
                        <>
                          <Link
                            to="/password-reset-requests"
                            onClick={() => { setProfileDropdownOpen(false); handleCloseSidebar(); }}
                            className="block w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 relative transition-colors"
                            role="menuitem"
                          >
                            <Key className="w-4 h-4 inline-block mr-3" />
                            Password Reset Requests
                            {resetRequestsCount > 0 && (
                              <span className="absolute right-2 top-1/2 transform -translate-y-1/2 inline-flex items-center justify-center px-2 py-1 text-xs font-bold leading-none text-red-100 bg-red-600 rounded-full">
                                {resetRequestsCount}
                              </span>
                            )}
                          </Link>
                          <Link
                            to="/system-settings"
                            onClick={() => { setProfileDropdownOpen(false); handleCloseSidebar(); }}
                            className="block w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                            role="menuitem"
                          >
                            <SettingsIcon className="w-4 h-4 inline-block mr-3" />
                            System Settings
                          </Link>
                          <div className="border-t border-gray-100"></div>
                        </>
                      )}

                      <button
                        onClick={handleLogout}
                        className="block w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors font-medium"
                        role="menuitem"
                      >
                        <LogOut className="w-4 h-4 inline-block mr-3" />
                        Log Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Offline Banner */}
        {!isOnline && (
          <div className="bg-yellow-500 text-white text-center p-2 text-sm font-medium">
            You are currently offline. Some features may not be available, and data might be outdated.
          </div>
        )}

        {/* Page content */}
        <main className="flex-1 overflow-auto bg-gray-50">
          <Outlet />
        </main>
      </div>

      {/* Sidebar overlay on mobile */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 z-30 md:hidden"
          onClick={handleCloseSidebar}
        />
      )}

      <ChangePasswordModal
        isOpen={showChangePasswordModal}
        onClose={() => setShowChangePasswordModal(false)}
      />
      <ForgotPasswordModal
        isOpen={showForgotPasswordModal}
        onClose={() => setShowForgotPasswordModal(false)}
      />
    </div>
  )
}