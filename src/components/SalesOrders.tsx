import React, { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Search, Eye, Check, X, CheckCircle, RotateCcw, Filter, User, DollarSign, Truck, FileText, Calendar, ShieldOff, Download, Scale, Package, Circle, CircleDot, CheckSquare, AlertTriangle, ArrowRightLeft, RefreshCw, MapPin, Lock } from 'lucide-react' // Added MapPin
import { useAuth } from '../hooks/useAuth'
import { supabase, Order as SupabaseOrder, OrderItem as SupabaseOrderItem } from '../lib/supabase'
import { PaymentConfirmationModal } from './PaymentConfirmationModal'
import { BillPrintLayout } from './BillPrintLayout'
import { sendBillEmail } from '../lib/emailService'
import { useLocation } from 'react-router-dom'
import { isOffHoursSriLanka } from '../utils/timeUtils'
import { SecurityCheckModal } from './SecurityCheckModal'
import { FinalDeliveryWeightModal } from './FinalDeliveryWeightModal'
import { LoadedQuantityModal } from './LoadedQuantityModal' // Added import for LoadedQuantityModal
import { formatCurrency, formatDate } from '../utils/formatters'
import { SearchableCustomerDropdown } from './SearchableCustomerDropdown'
import { TaxInvoiceModal } from './TaxInvoiceModal'
import { sendTaxInvoiceEmail, sendTaxInvoiceEmailJS } from '../lib/emailService'
import { uploadTaxInvoicePDFAndGetUrl } from '../lib/taxInvoicePDFExport'
import { getOrCreateTaxInvoiceNo } from '../lib/taxInvoiceNumber'
import TransferOrderModal from './TransferOrderModal' // Step 1: Import the TransferOrderModal

// Helper function to convert from kg to display unit
const convertFromKg = (kgValue: number, unitType: string, weightPerPackKg?: number): number => {
  if (unitType === 'Packs' && weightPerPackKg && weightPerPackKg > 0) {
    return kgValue / weightPerPackKg;
  } else if (unitType === 'g') {
    return kgValue * 1000;
  }
  return kgValue;
};

// Import file-saver for CSV export
import { saveAs } from 'file-saver'

// Import the new mPrint service and device detection
import { isMobileOrTablet } from '../utils/deviceDetection';
import { generateBillPDF, downloadBillForMprint, validateAndPrepareHTML, validatePDFBlob } from '../lib/mprintService';
import { formatBagWeight } from '../utils/weightConversion'

// Helper function to generate a unique receipt number for individual payments
const generatePaymentReceiptNo = () => {
  const timestamp = new Date().getTime();
  const random = Math.floor(Math.random() * 10000);
  return `PAY-${timestamp}-${random}`;
};

interface OrderReturn {
  id: string
  order_item_id: string
  returned_quantity: number
  return_reason: string
  returned_by: string
  returned_at: string
  returned_by_user?: { username: string }
}

type Order = SupabaseOrder;
type OrderItem = SupabaseOrderItem;

// Predefined reasons for security check
const predefinedReasons = [
  'Missing Quantity',
  'Damaged Product',
  'Incorrect Labeling',
  'Unauthorized Product',
  'Documentation Mismatch',
  'Expired Product',
  'Overloaded/Improperly Loaded'
]

// Status priority map for custom sorting
const statusPriority: { [key: string]: number } = {
  'Assigned': 1,
  'Products Loaded': 2,
  'Product Reloaded': 3,
  'Security Check Incomplete': 4,
  'Security Checked': 4,
  'Security Check Bypassed Due to Off Hours': 4,
  'Departed Farm': 5,
  'Cancelled': 6,
  'Delivered - Payment Not Collected': 7,
  'Delivered - Payment Partially Collected': 8,
  'Delivered': 9,
  'Completed': 10,
  'Pending': 11,
}

// Price mapping based on payment category
const getPriceByPaymentCategory = (product: any, paymentCategory: string): number => {
  switch (paymentCategory) {
    case 'Dealer Cash':
      return product.price_dealer_cash || product.price || 0;
    case 'Dealer Credit':
      return product.price_dealer_credit || product.price || 0;
    case 'Distributor Cash':
      return product.price_distributor_cash || product.price || 0;
    case 'Distributor Credit':
      return product.price_distributor_credit || product.price || 0;
    case 'Walk-in Cash':
      return product.price_walkin_cash || product.price || 0;
    case 'Walk-in Credit':
      return product.price_walkin_credit || product.price || 0;
    case 'Key Outlet':
      return product.price_key_outlet || product.price || 0;
    default:
      return product.price || 0;
  }
};

// Helper function to aggregate quantities and determine unit type
const getAggregatedSecurityQuantities = (order: Order) => {
  let suggestedTotalQuantity = 0;
  let actualTotalQuantity = 0;

  let firstUnitType: string | null = null;
  let allSameUnit = true;
  let allPacksHaveWeight = true;

  // FIX 3: Filter out not_available items
  order.order_items.filter(item => !item.not_available).forEach(item => {
    if (item.products.unit_type === 'Packs' && item.products.weight_per_pack_kg !== null) {
      suggestedTotalQuantity += item.quantity * item.products.weight_per_pack_kg;
    } else {
      suggestedTotalQuantity += item.quantity;
      if (item.products.unit_type === 'Packs') {
        allPacksHaveWeight = false;
      }
    }

    if (item.actual_quantity_after_security_check !== null) {
      if (item.products.unit_type === 'Packs' && item.products.weight_per_pack_kg !== null) {
        actualTotalQuantity += item.actual_quantity_after_security_check * item.products.weight_per_pack_kg;
      } else {
        actualTotalQuantity += item.actual_quantity_after_security_check;
      }
    }

    if (firstUnitType === null) {
      firstUnitType = item.products.unit_type;
    } else if (firstUnitType !== item.products.unit_type) {
      allSameUnit = false;
    }
  });

  const suggestedUnitType = (allSameUnit && firstUnitType === 'Packs' && allPacksHaveWeight) || (allSameUnit && firstUnitType === 'Kg') ? 'Kg' : (allSameUnit && firstUnitType ? firstUnitType : 'Units');
  const actualUnitType = 'Kg';

  return {
    suggestedTotalQuantity,
    actualTotalQuantity,
    suggestedUnitType,
    actualUnitType
  };
};

// Helper function: Safe localStorage set with quota error handling
const safeLocalStorageSet = (key: string, value: string, userId?: string): boolean => {
  try {
    localStorage.setItem(key, value)
    return true
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22)) {
      console.warn(`[Cache] localStorage quota exceeded for key: ${key}. Clearing stale order cache entries.`)
      // Clear all stale sales_orders_data_ entries for this user to free space
      if (userId) {
        const keysToRemove: string[] = []
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k && k.startsWith(`sales_orders_data_${userId}`)) {
            keysToRemove.push(k)
          }
        }
        keysToRemove.forEach(k => localStorage.removeItem(k))
      }
      // Retry once after clearing
      try {
        localStorage.setItem(key, value)
        return true
      } catch (retryError) {
        console.warn(`[Cache] Still cannot cache after clearing. Skipping cache for key: ${key}`)
        return false
      }
    }
    return false
  }
}

export const SalesOrders: React.FC = () => {
  const { user } = useAuth()
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const { isOnline } = useAuth()
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState(user?.role === 'Sales Rep' ? 'Assigned' : 'all')
  const [deliveryDateFilter, setDeliveryDateFilter] = useState(user?.role === 'Sales Rep' ? new Date().toISOString().split('T')[0] : '')
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [showOrderModal, setShowOrderModal] = useState(false)
  const [showSecurityModal, setShowSecurityModal] = useState(false)
  
  const [customerFilter, setCustomerFilter] = useState('all')
  const [salesRepFilter, setSalesRepFilter] = useState('all')
  const [customersList, setCustomersList] = useState<{ id: string; name: string; payment_category?: string; place_of_supply?: string | null }[]>([]) // Updated type
  const [placeOfSupplyFilter, setPlaceOfSupplyFilter] = useState('all') // New state
  const [placeOfSupplyList, setPlaceOfSupplyList] = useState<string[]>([]) // New state
  const [selectedOrderForSecurity, setSelectedOrderForSecurity] = useState<Order | null>(null)
  const [securityNotes, setSecurityNotes] = useState('')
  const [selectedReasons, setSelectedReasons] = useState<string[]>([])
  const [showReturnModal, setShowReturnModal] = useState(false)
  const [selectedOrderItem, setSelectedOrderItem] = useState<OrderItem | null>(null)
  const [returnQuantity, setReturnQuantity] = useState(0)
  const [returnReason, setReturnReason] = useState('')
  const [processingReturn, setProcessingReturn] = useState(false)
  const [processing, setProcessing] = useState(false)

  // Payment state variables
  const [showPaymentConfirmationModal, setShowPaymentConfirmationModal] = useState(false)
  const [currentOrderForPayment, setCurrentOrderForPayment] = useState<Order | null>(null)
  const [paymentCollectedAmount, setPaymentCollectedAmount] = useState<number | ''>('')
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Net' | null>(null)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  const [processingPayment, setProcessingPayment] = useState(false)
  const [isSubsequentPayment, setIsSubsequentPayment] = useState(false)
  const [allowPartialPayment, setAllowPartialPayment] = useState(true)
  const [initialPaymentStatus, setInitialPaymentStatus] = useState<'full' | 'partial' | 'no_payment' | null>(null)

  const location = useLocation()
  const [salesRepsList, setSalesRepsList] = useState<{ id: string; username: string }[]>([])

  const [isOrdersFromCache, setIsOrdersFromCache] = useState(false)
  const [isFilterOptionsFromCache, setIsFilterOptionsFromCache] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false) // Added refresh state

  // New state for security check modal
  const [showSecurityCheckModal, setShowSecurityCheckModal] = useState(false)
  const [selectedOrderForSecurityCheck, setSelectedOrderForSecurityCheck] = useState<Order | null>(null)
  const [securityCheckLoading, setSecurityCheckLoading] = useState(false)

  // State to hold filtered orders for export
  const [filteredOrders, setFilteredOrders] = useState<Order[]>([])

  // State for final delivery weights
  const [finalDeliveryWeights, setFinalDeliveryWeights] = useState<Record<string, number>>({})

  // New state variables for weight management
  const [showWeightModal, setShowWeightModal] = useState(false)
  const [selectedOrderForWeights, setSelectedOrderForWeights] = useState<Order | null>(null)
  const [refreshWeights, setRefreshWeights] = useState(false)

  // NEW: State for loaded quantity modal
  const [selectedOrderForLoadedQuantity, setSelectedOrderForLoadedQuantity] = useState<Order | null>(null)
  const [loadedQuantityLoading, setLoadedQuantityLoading] = useState(false)

  // NEW: Pagination state
  const [currentPage, setCurrentPage] = useState(1)
  const [goToPage, setGoToPage] = useState('')
  const itemsPerPage = 20
  // Tax Invoice modal state
  const [showTaxInvoiceModal, setShowTaxInvoiceModal] = useState(false)
  // Tax Invoice loading and enhanced order state
  const [taxInvoiceLoading, setTaxInvoiceLoading] = useState(false)
  const [selectedOrderWithInvoice, setSelectedOrderWithInvoice] = useState<Order | null>(null)
  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage)

  // Step 2: Add state variable for transferring order
  const [transferringOrder, setTransferringOrder] = useState<Order | null>(null)

  // A) Add toast state
  const [emailToast, setEmailToast] = useState<{ message: string; type: 'success' | 'warning' } | null>(null)

  // State for offline cache message
  const [noOfflineCacheAvailable, setNoOfflineCacheAvailable] = useState(false)

  // B) Add helper to auto-dismiss the toast
  const showEmailToast = (message: string, type: 'success' | 'warning') => {
    setEmailToast({ message, type })
    setTimeout(() => setEmailToast(null), 4000)
  }

  // DELIVERED_STATUSES_FOR_TAX_INVOICE constant to gate tax invoice access
  const DELIVERED_STATUSES_FOR_TAX_INVOICE = [
    'Delivered',
    'Delivered - Payment Partially Collected',
    'Delivered - Payment Not Collected',
  ]

  // Helper function to get product loading status
  const getProductLoadingStatus = (item: OrderItem): 'not_started' | 'partial' | 'completed' => {
    if (!item.loaded_quantity) return 'not_started';
    if (item.bag_count === null || item.bag_count === undefined) return 'partial';
    return 'completed';
  };

  // Helper function to get loading progress for an order
  // FIX 4: Filter out not_available items
  const getOrderLoadingProgress = (order: Order): { completed: number; total: number; status: 'not_started' | 'partial' | 'completed' } => {
    const availableItems = order.order_items.filter(item => !item.not_available);
    const total = availableItems.length;
    let completed = 0;
    let partial = 0;
    
    availableItems.forEach(item => {
      const status = getProductLoadingStatus(item);
      if (status === 'completed') completed++;
      else if (status === 'partial') partial++;
    });
    
    let orderStatus: 'not_started' | 'partial' | 'completed' = 'not_started';
    if (completed === total) orderStatus = 'completed';
    else if (completed > 0 || partial > 0) orderStatus = 'partial';
    
    return { completed, total, status: orderStatus };
  };

  // Function to get current page orders
  const getCurrentPageOrders = () => {
    const startIndex = (currentPage - 1) * itemsPerPage
    const endIndex = startIndex + itemsPerPage
    return filteredOrders.slice(startIndex, endIndex)
  }

  // Function to handle page changes
  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setCurrentPage(newPage)
      setGoToPage('')
      // Optionally scroll to top of table
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  // Handle go to page input
  const handleGoToPage = () => {
    const pageNum = parseInt(goToPage)
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
      handlePageChange(pageNum)
    } else {
      alert(`Please enter a valid page number between 1 and ${totalPages}`)
    }
  }

  // Helper function to generate pagination numbers with ellipsis
  const getPageNumbers = (): (number | 'ellipsis')[] => {
    const delta = 2; // Number of pages to show before and after current page
    const range: number[] = [];
    const rangeWithDots: (number | 'ellipsis')[] = [];
    let l: number | null = null;

    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= currentPage - delta && i <= currentPage + delta)) {
        range.push(i);
      }
    }

    range.forEach((i) => {
      if (l) {
        if (i - l === 2) {
          rangeWithDots.push(l + 1);
        } else if (i - l !== 1) {
          rangeWithDots.push('ellipsis');
        }
      }
      rangeWithDots.push(i);
      l = i;
    });

    return rangeWithDots;
  };

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [filteredOrders.length])

  useEffect(() => {
    fetchOrders()
    fetchFilterOptions()
  }, [user?.id, user?.role, statusFilter, customerFilter, salesRepFilter, deliveryDateFilter, placeOfSupplyFilter, location.search]) // Added placeOfSupplyFilter

  // Real-time subscription for orders
  useEffect(() => {
    if (!user) return

    const channel = supabase
      .channel('orders-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          fetchOrders()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user?.id, user?.role])

  // Effect to refresh orders when weights are updated
  useEffect(() => {
    if (refreshWeights) {
      fetchOrders()
    }
  }, [refreshWeights])

  // Update filteredOrders when orders or filters change
  useEffect(() => {
    const filtered = getFilteredAndSearchedOrders();
    setFilteredOrders(filtered);
  }, [orders, searchTerm, statusFilter, customerFilter, salesRepFilter, deliveryDateFilter]);

  useEffect(() => {
    if (!isOnline) return
    const queryParams = new URLSearchParams(location.search)
    const orderId = queryParams.get('orderId')
    if (orderId && orders.length > 0) {
      const orderToOpen = orders.find(order => order.id === orderId)
      if (orderToOpen) {
        openOrderModal(orderToOpen)
      }
    }
  }, [orders, location.search])

  const fetchFilterOptions = async () => {
    try {
      setIsFilterOptionsFromCache(false)
      const cacheKeyCustomers = 'sales_orders_customers_filter'
      const cacheKeySalesReps = 'sales_orders_sales_reps_filter'

      if (!isOnline) {
        const cachedCustomers = localStorage.getItem(cacheKeyCustomers)
        const cachedSalesReps = localStorage.getItem(cacheKeySalesReps)
        if (cachedCustomers && cachedSalesReps) {
          const cachedParsed = JSON.parse(cachedCustomers)
          setCustomersList(cachedParsed)
          const distinctPosCached = [...new Set(cachedParsed.map((c: any) => c.place_of_supply).filter(Boolean))] as string[]
          setPlaceOfSupplyList(distinctPosCached)
          setSalesRepsList(JSON.parse(cachedSalesReps))
          setIsFilterOptionsFromCache(true)
          return
        }
      }

      const { data: customersData, error: customersError } = await supabase.from('customers').select('id, name, payment_category, tin_number, place_of_supply').order('name')
      if (customersError) throw customersError
      setCustomersList(customersData || [])
      const distinctPos = [...new Set((customersData || []).map(c => c.place_of_supply).filter(Boolean))] as string[]
      setPlaceOfSupplyList(distinctPos)
      localStorage.setItem(cacheKeyCustomers, JSON.stringify(customersData))

      const { data: salesRepsData, error: salesRepsError } = await supabase.from('users').select('id, username').eq('role', 'Sales Rep').order('username')
      if (salesRepsError) throw salesRepsError
      setSalesRepsList(salesRepsData || [])
      localStorage.setItem(cacheKeySalesReps, JSON.stringify(salesRepsData))
    } catch (error) {
      console.error('Error fetching filter options:', error)
      const cachedCustomers = localStorage.getItem('sales_orders_customers_filter')
      const cachedSalesReps = localStorage.getItem('sales_orders_sales_reps_filter')
      if (cachedCustomers && cachedSalesReps) {
        const cachedParsed = JSON.parse(cachedCustomers)
        setCustomersList(cachedParsed)
        const distinctPosCached = [...new Set(cachedParsed.map((c: any) => c.place_of_supply).filter(Boolean))] as string[]
        setPlaceOfSupplyList(distinctPosCached)
        setSalesRepsList(JSON.parse(cachedSalesReps))
        setIsFilterOptionsFromCache(true)
      } else {
        setCustomersList([])
        setSalesRepsList([])
      }
    }
  }

  // FIX 1: Add shared getBillingQuantity helper
  // Convert stored Kg quantity back to billing units for price calculation
  const getBillingQuantity = (quantityKg: number, item: any): number => {
    if (
      item.products?.unit_type === 'Packs' &&
      item.products?.weight_per_pack_kg &&
      item.products.weight_per_pack_kg > 0
    ) {
      return quantityKg / item.products.weight_per_pack_kg;
    }
    return quantityKg;
  };

  // FIX 2: Fix getOrderTotal Helper Function - Filter out not_available items
  const getOrderTotal = (order: Order) => {
    return order.order_items.filter(item => !item.not_available).reduce((total, item) => {
      // Priority: final_delivery_weight_kg > loaded_quantity > quantity
      let billingQuantity = item.quantity
      
      if (item.loaded_quantity && item.loaded_quantity > 0) {
        billingQuantity = item.loaded_quantity
      }
      
      if (item.final_delivery_weight_kg && item.final_delivery_weight_kg > 0) {
        billingQuantity = item.final_delivery_weight_kg
      }
      
      // FIX 2: Use getBillingQuantity helper
      const itemTotal = getBillingQuantity(billingQuantity, item) * item.price
      return total + itemTotal
    }, 0)
  }

  // Helper function to check if a product is a chicken product
  const isChickenProduct = (category_code: string | undefined): boolean => {
    if (!category_code) return false
    const chickenCategoryCodes = ['BT', 'LD', 'OC', 'PS', 'WT']
    return chickenCategoryCodes.includes(category_code.toUpperCase())
  }

  // Helper function to calculate order total with final weights - Filter out not_available items
  const calculateOrderTotalWithFinalWeights = (order: Order, weights: Record<string, number>): number => {
    let newTotal = 0

    order.order_items.filter(item => !item.not_available).forEach(item => {
      let itemTotal = 0
      
      if (weights[item.id] !== undefined && weights[item.id] > 0) {
        // Use final weight for chicken products
        const finalWeight = weights[item.id]
        const pricePerUnit = item.price
        const discountFactor = item.discount ? (1 - item.discount / 100) : 1
        itemTotal = getBillingQuantity(finalWeight, item) * pricePerUnit * discountFactor
      } else {
        // Use original calculation for non-chicken or items without final weight
        const discountFactor = item.discount ? (1 - item.discount / 100) : 1
        itemTotal = getBillingQuantity(item.quantity, item) * item.price * discountFactor
      }
      
      newTotal += itemTotal
    })

    // Apply VAT if applicable
    if (order.is_vat_applicable) {
      newTotal *= (1 + 0.18) // 18% VAT
    }

    return Math.round(newTotal * 100) / 100 // Round to 2 decimal places
  }

  // Check if order has chicken products - Filter out not_available items
  const hasChickenProducts = (order: Order): boolean => {
    const chickenCodes = ['BT', 'LD', 'OC', 'PS', 'WT']
    return order.order_items?.filter(item => !item.not_available).some(item => {
      const categoryCode = item.products?.categories?.category_code || item.category_id
      const categoryName = item.products?.categories?.category_name || item.category_name
      return chickenCodes.includes(categoryCode?.toUpperCase() || '') ||
             (categoryName?.toLowerCase().includes('chicken') || false)
    }) || false
  }

  // Open weight management modal
  const handleOpenWeightModal = (order: Order) => {
    if (user?.role !== 'Sales Rep') {
      alert('Only Sales Representatives can manage final delivery weights')
      return
    }
    setSelectedOrderForWeights(order)
    setShowWeightModal(true)
  }

  // Close weight management modal
  const handleCloseWeightModal = () => {
    setShowWeightModal(false)
    setSelectedOrderForWeights(null)
  }

  // Callback after weights are saved
  const handleWeightsSaved = () => {
    setShowWeightModal(false)
    setSelectedOrderForWeights(null)
    setRefreshWeights(prev => !prev) // Trigger re-fetch of orders
    alert('Final delivery weights saved successfully!')
  }

  // CHANGE 1: Update function signature to include bagCount and isDraft
  const handleUpdateLoadedQuantities = async (
    orderId: string,
    itemsData: Array<{ 
      itemId: string; 
      loadedQuantity: number | null;
      bagCount: number | null;
      notAvailable?: boolean; // Added notAvailable flag
    }>,
    isDraft: boolean
  ) => {
    setLoadedQuantityLoading(true);
    try {
      // Update each order item with loaded quantities and bag count
      for (const item of itemsData) {
        // Change 1 — Save not_available to DB
        const { error: itemError } = await supabase
          .from('order_items')
          .update({
            loaded_quantity: item.loadedQuantity,
            bag_count: item.bagCount,
            not_available: item.notAvailable ?? false,
            loaded_quantity_updated_by: item.loadedQuantity !== null ? user!.id : null,
            loaded_quantity_updated_at: item.loadedQuantity !== null ? new Date().toISOString() : null,
            bag_count_updated_by: item.bagCount !== null ? user!.id : null,
            bag_count_updated_at: item.bagCount !== null ? new Date().toISOString() : null,
          })
          .eq('id', item.itemId);
  
        if (itemError) {
          console.error('Error updating order item:', itemError);
          throw new Error(`Failed to update item: ${itemError.message}`);
        }
      }
  
      // Determine the loaded_quantities_status
      const loadedQuantitiesStatus = isDraft ? 'draft' : 'completed';
  
      // Update order with loaded_quantities_status
      const { error: statusUpdateError } = await supabase
        .from('orders')
        .update({
          loaded_quantities_status: loadedQuantitiesStatus,
        })
        .eq('id', orderId);
  
      if (statusUpdateError) {
        console.error('Error updating order status:', statusUpdateError);
        throw new Error(`Failed to update order status: ${statusUpdateError.message}`);
      }
  
      // Only perform the following actions if NOT a draft
      if (!isDraft) {
        // Calculate and update order totals
        let newSubtotal = 0;
        for (const itemData of itemsData) {
          const orderItem = orders
            .find(o => o.id === orderId)
            ?.order_items?.find(oi => oi.id === itemData.itemId);
          
          if (orderItem) {
            // Skip inventory reduction for products marked as Not Available
            // CHANGE 1: Updated condition to check notAvailable flag instead of loadedQuantity === 0
            if (itemData.notAvailable) continue;
            
            const loadedQty = itemData.loadedQuantity ?? orderItem.quantity;
            const itemPrice = orderItem.price;
            const itemDiscount = orderItem.discount || 0;
            
            // FIX 3: Convert loaded quantity from Kg to billing units for pack products
            const billingQty =
              orderItem.products?.unit_type === 'Packs' &&
              orderItem.products?.weight_per_pack_kg &&
              orderItem.products.weight_per_pack_kg > 0
                ? loadedQty / orderItem.products.weight_per_pack_kg
                : loadedQty;
            
            // CHANGE 2: Floor item total at zero to prevent negative line total if discount was applied to a now-unavailable product
            const itemTotal = Math.max(0, (billingQty * itemPrice) - itemDiscount);
            newSubtotal += itemTotal;
          }
        }
  
        const order = orders.find(o => o.id === orderId);
        if (!order) {
          throw new Error('Order not found');
        }
  
        const newVatAmount = order.is_vat_applicable ? newSubtotal * 0.18 : 0;
        const newTotalAmount = newSubtotal + newVatAmount;
  
        const { error: orderUpdateError } = await supabase
          .from('orders')
          .update({
            total_amount: newTotalAmount,
            vat_amount: newVatAmount,
            status: 'Products Loaded',
          })
          .eq('id', orderId);
  
        if (orderUpdateError) {
          console.error('Error updating order totals:', orderUpdateError);
          throw new Error(`Failed to update order totals: ${orderUpdateError.message}`);
        }
  
        console.log(`Updated order ${orderId} - New Total: Rs ${newTotalAmount.toFixed(2)} (VAT: Rs ${newVatAmount.toFixed(2)})`);
  
        // Reduce inventory based on loaded quantity
        for (const itemData of itemsData) {
          const orderItem = order.order_items?.find(oi => oi.id === itemData.itemId);
          if (!orderItem) continue;
  
          // Skip inventory reduction for products marked as Not Available
          // CHANGE 1: Updated condition to check notAvailable flag instead of loadedQuantity === 0
          if (itemData.notAvailable) continue;
  
          const quantityToReduce = itemData.loadedQuantity ?? orderItem.quantity;
          
          const { data: product, error: fetchError } = await supabase
            .from('products')
            .select('quantity')
            .eq('id', orderItem.item_id)
            .single();
          
          if (fetchError) {
            console.error('Error fetching product:', fetchError);
            throw new Error(`Failed to fetch product inventory: ${fetchError.message}`);
          }
          
          const { data: currentOrderItem, error: orderItemError } = await supabase
            .from('order_items')
            .select('inventory_reduced, previous_loaded_quantity')
            .eq('id', itemData.itemId)
            .single();
          
          if (orderItemError) {
            console.error('Error fetching order item:', orderItemError);
            throw new Error(`Failed to fetch order item: ${orderItemError.message}`);
          }
          
          let inventoryAdjustment = 0;
          
          if (currentOrderItem.inventory_reduced && currentOrderItem.previous_loaded_quantity !== null) {
            inventoryAdjustment = quantityToReduce - currentOrderItem.previous_loaded_quantity;
            console.log(`Order item ${itemData.itemId}: Previous loaded = ${currentOrderItem.previous_loaded_quantity}, New loaded = ${quantityToReduce}, Adjustment = ${inventoryAdjustment}`);
          } else {
            inventoryAdjustment = quantityToReduce;
            console.log(`Order item ${itemData.itemId}: First time reduction = ${inventoryAdjustment}`);
          }
          
          const newQuantity = parseFloat((product.quantity - inventoryAdjustment).toFixed(2));
          
          if (newQuantity < 0) {
            const productName = orderItem.products?.name || 'Unknown Product';
            throw new Error(
              `Insufficient inventory for ${productName}. Available: ${product.quantity} ${orderItem.products?.unit_type || 'Kg'}, Requested: ${inventoryAdjustment > 0 ? inventoryAdjustment : quantityToReduce} ${orderItem.products?.unit_type || 'Kg'}`
            );
          }
          
          const { error: updateError } = await supabase
            .from('products')
            .update({ quantity: newQuantity })
            .eq('id', orderItem.item_id);
          
          if (updateError) {
            console.error('Error updating inventory:', updateError);
            throw new Error(`Failed to reduce inventory for product ${orderItem.item_id}: ${updateError.message}`);
          }
          
          const { error: markError } = await supabase
            .from('order_items')
            .update({
              inventory_reduced: true,
              previous_loaded_quantity: quantityToReduce
            })
            .eq('id', itemData.itemId);
          
          if (markError) {
            console.error('Error marking inventory as reduced:', markError);
          }
          
          console.log(`Updated inventory for product ${orderItem.item_id}: ${product.quantity} -> ${newQuantity} (adjustment: ${inventoryAdjustment})`);
        }

        // TAX INVOICE EMAIL BLOCK REMOVED (Change 1)
      }
  
      alert(isDraft 
        ? 'Loaded quantities saved as draft! Complete remaining products to finalize.' 
        : 'Loaded quantities confirmed successfully!');
  
      await fetchOrders();
      setSelectedOrderForLoadedQuantity(null);
    } catch (err: any) {
      console.error('Error updating loaded quantities:', err);
      throw err;
    } finally {
      setLoadedQuantityLoading(false);
    }
  };

  // Updated applyCustomSorting with new logic: Primary sort by updated_at descending, secondary by status priority
  const applyCustomSorting = (ordersData: Order[]): Order[] => {
    if (!ordersData || ordersData.length === 0) return ordersData;

    return [...ordersData].sort((a, b) => {
      // Primary: latest updated first
      const dateA = new Date(a.updated_at || a.created_at).getTime()
      const dateB = new Date(b.updated_at || b.created_at).getTime()
      if (dateB !== dateA) return dateB - dateA

      // Secondary tiebreaker: status priority
      const priorityA = statusPriority[a.status] || 999
      const priorityB = statusPriority[b.status] || 999
      return priorityA - priorityB
    })
  }

  const fetchOrders = async () => {
    if (!user) return
    setLoading(true)
    setNoOfflineCacheAvailable(false)
    setIsOrdersFromCache(false)
    const cacheKey = `sales_orders_data_${user.id}_${statusFilter}_${customerFilter}_${placeOfSupplyFilter}_${salesRepFilter}_${deliveryDateFilter}` // Updated cache key

    if (!isOnline) {
      const cachedData = localStorage.getItem(cacheKey)
      if (cachedData) {
        try {
          const parsed = JSON.parse(cachedData)
          // Added TTL check for cache freshness (5 minutes)
          const cacheAge = Date.now() - (parsed.timestamp || 0)
          const FIVE_MINUTES = 5 * 60 * 1000
          if (cacheAge < FIVE_MINUTES) {
            const sortedData = applyCustomSorting(parsed.data || parsed) // parsed.data for new format, parsed for old
            setOrders(sortedData)
            setIsOrdersFromCache(true)
            setLoading(false)
            return
          }
          // If too old, fall through to fetch fresh data
        } catch (error) {
          console.error('Error parsing cached data:', error)
        }
      }
      // No cached data available when offline
      setNoOfflineCacheAvailable(true)
      setLoading(false)
      return
    }

    try {
      const MAX_CACHE_SIZE_BYTES = 1.5 * 1024 * 1024 // 1.5 MB
      
      // Check if this is an unfiltered query that should skip caching
      const isUnfilteredQuery = 
        statusFilter === 'all' && 
        customerFilter === 'all' && 
        placeOfSupplyFilter === 'all' && 
        salesRepFilter === 'all' && 
        !deliveryDateFilter

      let query = supabase
        .from('orders')
        .select(`
          id, customer_id, status, created_by, assigned_to, completed_by, security_check_status,
          security_check_notes, vehicle_number, created_at, updated_at, completed_at, order_display_id,
          purchase_order_id, payment_method, receipt_no, delivery_date, payment_status, collected_amount,
          total_amount, vat_amount, is_vat_applicable, loaded_quantities_status, final_delivery_weight_locked,
          transfer_status, transferred_to_pending, transferred_to_username, transferred_from_user_id,
          customers(name, address, phone_number, email, vat_status, payment_category, tin_number, place_of_supply),
          order_items(
            id,
            order_id,
            quantity,
            price,
            discount,
            returned_quantity,
            actual_quantity_after_security_check,
            final_delivery_weight_kg,
            loaded_quantity,
            bag_count,  
            bag_count_updated_by,  
            bag_count_updated_at,  
            loaded_quantity_updated_by,
            loaded_quantity_updated_at,
            item_id,
            not_available,
            products(id, name, unit_type, weight_per_pack_kg, price_cash, price_credit, price_dealer_cash, price_dealer_credit, price_hotel_non_vat, price_hotel_vat, category_id, product_id, sku, categories(category_id, category_name, category_code))
          ),
          assigned_user:users!orders_assigned_to_fkey(username),
          completed_user:users!orders_completed_by_fkey(username),
          order_payments(id, amount, payment_method, receipt_no, collected_by, payment_date, cheque_number, cheque_date)
        `)

      if (statusFilter !== 'all' && statusFilter !== 'Transferred') query = query.eq('status', statusFilter)
      if (customerFilter !== 'all') query = query.eq('customer_id', customerFilter)
      if (salesRepFilter !== 'all') query = query.eq('assigned_to', salesRepFilter)
      if (deliveryDateFilter) query = query.eq('delivery_date', deliveryDateFilter)
      if ((user.role === 'Admin' || user.role === 'Super Admin') && placeOfSupplyFilter !== 'all') query = query.eq('customers.place_of_supply', placeOfSupplyFilter) // New filter

      if (user.role === 'Sales Rep') {
        if (statusFilter === 'Transferred') {
          // Show orders this rep transferred out — they are now assigned to someone else
          // but we track the original sender via transferred_from_user_id
          query = query.eq('transfer_status', 'transferred_out').eq('transferred_from_user_id', user.id)
        } else {
          // Exclude orders where THIS rep is the one who transferred it out.
          // transferred_from_user_id = user.id means this rep sent it away.
          // We want: assigned_to = user.id AND NOT (transfer_status = 'transferred_out' AND transferred_from_user_id = user.id)
          // Rewritten as OR: assigned_to = user.id AND (transfer_status != 'transferred_out' OR transferred_from_user_id != user.id OR transferred_from_user_id IS NULL)
          query = query.eq('assigned_to', user.id).or(
            `transfer_status.neq.transferred_out,transferred_from_user_id.neq.${user.id},transferred_from_user_id.is.null`
          )
        }
      }

      if (user.role === 'Order Manager') { query = query.in('status', ['Assigned', 'Product Reloaded']); }

      if (user.role === 'Security Guard') {
        query = query.eq('loaded_quantities_status', 'completed');
      }

      const { data, error } = await query
      if (error) throw error
      
      const sortedData = applyCustomSorting(data || [])
      setOrders(sortedData)
      console.log("Fetched orders data (in fetchOrders):", sortedData)
      
      // Store data with timestamp for TTL check, but skip for unfiltered queries or if data is too large
      if (!isUnfilteredQuery) {
        // Trim payment history from cached data to reduce size
        const trimmedForCache = sortedData.map(order => ({
          ...order,
          order_payments: [] // strip payment history from list cache
        }))
        const serialised = JSON.stringify({ data: trimmedForCache, timestamp: Date.now() })
        if (serialised.length <= MAX_CACHE_SIZE_BYTES) {
          safeLocalStorageSet(cacheKey, serialised, user.id)
        } else {
          console.warn(`[Cache] Data too large to cache (${(serialised.length / 1024).toFixed(0)} KB). Skipping cache for key: ${cacheKey}`)
        }
      }
    } catch (error) {
      console.error('Error fetching orders:', error)
      const cachedData = localStorage.getItem(`sales_orders_data_${user.id}_${statusFilter}_${customerFilter}_${placeOfSupplyFilter}_${salesRepFilter}_${deliveryDateFilter}`) // Updated cache key
      if (cachedData) {
        try {
          const parsed = JSON.parse(cachedData)
          // Check TTL for fallback cache as well
          const cacheAge = Date.now() - (parsed.timestamp || 0)
          const FIVE_MINUTES = 5 * 60 * 1000
          if (cacheAge < FIVE_MINUTES) {
            const sortedData = applyCustomSorting(parsed.data || parsed)
            setOrders(sortedData)
            setIsOrdersFromCache(true)
          } else {
            setOrders([])
          }
        } catch (parseError) {
          console.error('Error parsing cached data:', parseError)
          setOrders([])
        }
      } else {
        setOrders([])
      }
    } finally {
      setLoading(false)
    }
  }

  // Added manual refresh function to clear cache and refetch
  const handleManualRefresh = async () => {
    if (!user) return
    setIsRefreshing(true)
    // Clear all localStorage cache keys for this user
    const keysToRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith(`sales_orders_data_${user.id}`)) {
        keysToRemove.push(key)
      }
    }
    keysToRemove.forEach(key => localStorage.removeItem(key))
    // Fetch fresh data
    await fetchOrders()
    setIsRefreshing(false)
  }

  // Export to Excel/CSV function
  const handleExportToExcel = () => {
    if (filteredOrders.length === 0) {
      alert('No orders to export.');
      return;
    }

    const headers = [
      'Order ID',
      'Order Status',
      'Delivery Date',
      'Customer Name',
      'Customer Phone',
      'Customer Email',
      'Customer Address',
      'Customer VAT Status',
      'Customer TIN Number',
      'Sales Rep',
      'Vehicle Number',
      'Total Amount (Rs)',
      'VAT Amount (Rs)',
      'Is VAT Applicable',
      'Payment Status',
      'Collected Amount (Rs)',
      'Remaining Balance (Rs)',
      'Last Payment Method',
      'Last Payment Receipt No',
      'Last Payment Cheque No',
      'Last Payment Cheque Date',
      'Order Items',
      'Security Check Status',
      'Security Check Notes',
      'Created At',
    ];

    const csvRows = filteredOrders.map(order => {
      const customer = order.customers;
      const salesRep = order.assigned_user;
      
      // Get the last payment (most recent)
      const lastPayment = order.order_payments && order.order_payments.length > 0
        ? order.order_payments.reduce((latest, current) => {
            const latestDate = latest?.payment_date ? new Date(latest.payment_date).getTime() : 0;
            const currentDate = current?.payment_date ? new Date(current.payment_date).getTime() : 0;
            return currentDate > latestDate ? current : latest;
          })
        : null;

      // Summarize order items
      const orderItemsSummary = order.order_items
        .map(item => `${item.products?.name || 'N/A'} (${item.quantity} ${item.products?.unit_type || 'Unit'})`)
        .join('; ');

      const totalCollected = order.collected_amount || 0;
      const remainingBalance = (order.total_amount || getOrderTotal(order)) - totalCollected;

      // Helper function to escape CSV special characters
      const escapeCSV = (value: any) => {
        if (value === null || value === undefined) return '';
        const stringValue = String(value);
        if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
          return `"${stringValue.replace(/"/g, '""')}"`;
        }
        return stringValue;
      };

      return [
        escapeCSV(order.order_display_id || ''),
        escapeCSV(order.status || ''),
        escapeCSV(order.delivery_date ? formatDate(order.delivery_date) : ''),
        escapeCSV(customer?.name || ''),
        escapeCSV(customer?.phone_number || ''),
        escapeCSV(customer?.email || ''),
        escapeCSV(customer?.address || ''),
        escapeCSV(customer?.vat_status || ''),
        escapeCSV(customer?.tin_number || ''),
        escapeCSV(salesRep?.username || ''),
        escapeCSV(order.vehicle_number || ''),
        escapeCSV((order.total_amount || getOrderTotal(order)).toFixed(2)),
        escapeCSV((order.vat_amount || 0).toFixed(2)),
        escapeCSV(order.is_vat_applicable ? 'Yes' : 'No'),
        escapeCSV(order.payment_status || ''),
        escapeCSV(totalCollected.toFixed(2)),
        escapeCSV(remainingBalance.toFixed(2)),
        escapeCSV(lastPayment?.payment_method || ''),
        escapeCSV(lastPayment?.receipt_no || ''),
        escapeCSV(lastPayment?.cheque_number || ''),
        escapeCSV(lastPayment?.cheque_date ? formatDate(lastPayment.cheque_date) : ''),
        escapeCSV(orderItemsSummary),
        escapeCSV(order.security_check_status || ''),
        escapeCSV(order.security_check_notes || ''),
        escapeCSV(new Date(order.created_at).toLocaleString()),
      ].join(',');
    });

    const csvString = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const today = new Date().toISOString().split('T')[0];
    saveAs(blob, `SalesOrders_Export_${today}.csv`);
  };

  const getAvailableStatusOptions = (order: Order) => {
    const currentStatus = order.status
    const userRole = user?.role

    if (!userRole) return []

    const allStatuses = [
      { value: 'Pending', label: 'Pending' },
      { value: 'Assigned', label: 'Assigned' },
      { value: 'Products Loaded', label: 'Products Loaded' },
      { value: 'Product Reloaded', label: 'Product Reloaded' },
      { value: 'Security Check Incomplete', label: 'Security Check Incomplete' },
      { value: 'Security Checked', label: 'Security Checked' },
      { value: 'Security Check Bypassed Due to Off Hours', label: 'Security Check Bypassed Due to Off Hours' },
      { value: 'Departed Farm', label: 'Departed Farm' },
      { value: 'Delivered', label: 'Delivered - Full Payment Collected' },
      { value: 'Delivered - Payment Partially Collected', label: 'Delivered - Partial Payment Collected' },
      { value: 'Delivered - Payment Not Collected', label: 'Delivered - No Payment Collected' },
      { value: 'Cancelled', label: 'Cancelled' },
      { value: 'Completed', label: 'Completed' }
    ]

    const baseOptions = userRole === 'Security Guard'
      ? allStatuses.filter(opt => opt.value !== 'Product Reloaded')
      : allStatuses

    switch (userRole) {
      case 'Sales Rep':
        switch (currentStatus) {
          case 'Assigned':
            // CHANGE 1 — Remove "Products Loaded" from Sales Rep's allowed transitions
            return baseOptions.filter(opt => ['Assigned'].includes(opt.value))
          case 'Products Loaded':
            return baseOptions.filter(opt => opt.value === 'Products Loaded')
          case 'Security Check Incomplete':
            return baseOptions.filter(opt => ['Security Check Incomplete', 'Product Reloaded'].includes(opt.value))
          case 'Security Checked':
            return baseOptions.filter(opt => ['Security Checked', 'Departed Farm'].includes(opt.value))
          case 'Security Check Bypassed Due to Off Hours':
            return baseOptions.filter(opt => ['Security Check Bypassed Due to Off Hours', 'Departed Farm'].includes(opt.value))
          case 'Departed Farm':
            return [
              { value: 'Departed Farm', label: 'Departed Farm' },
              { value: 'Cancelled', label: 'Cancelled' },
              { value: 'Delivered', label: 'Delivered - Full Payment Collected' },
              { value: 'Delivered - Payment Partially Collected', label: 'Delivered - Partial Payment Collected' },
              { value: 'Delivered - Payment Not Collected', label: 'Delivered - No Payment Collected' },
            ]
          case 'Delivered - Payment Not Collected':
          case 'Delivered - Payment Partially Collected':
            return baseOptions.filter(opt => [
              currentStatus,
              'Delivered',
              'Delivered - Payment Partially Collected',
            ].includes(opt.value))
          case 'Delivered':
            return baseOptions.filter(opt => opt.value === currentStatus)
          default:
            return baseOptions.filter(opt => opt.value === currentStatus)
        }

      case 'Security Guard':
        switch (currentStatus) {
          case 'Products Loaded':
          case 'Product Reloaded':
            return baseOptions.filter(opt => ['Products Loaded', 'Security Checked', 'Security Check Incomplete'].includes(opt.value))
          case 'Security Check Incomplete':
            return baseOptions.filter(opt => opt.value === 'Security Check Incomplete')
          default:
            return baseOptions.filter(opt => opt.value === currentStatus)
        }

      case 'Admin':
      case 'Super Admin':
      case 'Order Manager':
      case 'Finance Admin':
        return baseOptions

      default:
        return baseOptions.filter(opt => opt.value === currentStatus)
    }
  }

  // Change A: Add the limit-check helper function
  const checkCustomerPaymentLimits = async (
    customerId: string,
    newStatus: Order['status'],
    currentOrderId: string
  ): Promise<{ blocked: boolean; message: string }> => {
    // Only check for the two restricted statuses
    if (
      newStatus !== 'Delivered - Payment Partially Collected' &&
      newStatus !== 'Delivered - Payment Not Collected'
    ) {
      return { blocked: false, message: '' }
    }

    try {
      // Fetch customer limits
      const { data: customer, error: customerError } = await supabase
        .from('customers')
        .select('name, max_partial_payment_orders, max_no_payment_orders')
        .eq('id', customerId)
        .single()

      if (customerError || !customer) {
        return { blocked: false, message: '' }
      }

      if (newStatus === 'Delivered - Payment Partially Collected') {
        if (customer.max_partial_payment_orders == null) {
          return { blocked: false, message: '' }
        }
        // Count existing orders in this status for this customer (excluding current order)
        const { count, error: countError } = await supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('customer_id', customerId)
          .eq('status', 'Delivered - Payment Partially Collected')
          .neq('id', currentOrderId)

        if (countError) return { blocked: false, message: '' }

        const currentCount = count ?? 0
        if (currentCount >= customer.max_partial_payment_orders) {
          return {
            blocked: true,
            message: `Cannot set status: Customer "${customer.name}" already has ${currentCount} order(s) with "Partial Payment" status, which meets the set limit of ${customer.max_partial_payment_orders}. The outstanding balance must be settled before this order can be set to partial payment.`
          }
        }
      }

      if (newStatus === 'Delivered - Payment Not Collected') {
        if (customer.max_no_payment_orders == null) {
          return { blocked: false, message: '' }
        }
        const { count, error: countError } = await supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('customer_id', customerId)
          .eq('status', 'Delivered - Payment Not Collected')
          .neq('id', currentOrderId)

        if (countError) return { blocked: false, message: '' }

        const currentCount = count ?? 0
        if (currentCount >= customer.max_no_payment_orders) {
          return {
            blocked: true,
            message: `Cannot set status: Customer "${customer.name}" already has ${currentCount} order(s) with "No Payment" status, which meets the set limit of ${customer.max_no_payment_orders}. The outstanding balance must be settled before this order can be set to no payment.`
          }
        }
      }

      return { blocked: false, message: '' }
    } catch (err) {
      console.error('Error checking customer payment limits:', err)
      return { blocked: false, message: '' }
    }
  }

  // Change B: Call the check inside handleUpdateOrderStatus (modified top portion)
  const handleUpdateOrderStatus = async (orderId: string, newStatus: Order['status']) => {
    if (!user) return

    // CHANGE 2 — Add a hard guard inside handleUpdateOrderStatus
    // Only Order Manager (via the LoadedQuantity flow) can set Products Loaded
    if (newStatus === 'Products Loaded' && user.role === 'Sales Rep') {
      alert('Only the Order Manager can change the status to "Products Loaded". Please wait for the Order Manager to complete product loading.')
      return
    }

    setProcessing(true)

    try {
      // Check customer payment limits before allowing the status change
      const order = orders.find(o => o.id === orderId)
      if (order && (newStatus === 'Delivered - Payment Partially Collected' || newStatus === 'Delivered - Payment Not Collected')) {
        const limitCheck = await checkCustomerPaymentLimits(order.customer_id, newStatus, orderId)
        if (limitCheck.blocked) {
          alert(limitCheck.message)
          setProcessing(false)
          return
        }
      }

      if (newStatus === 'Departed Farm') {
        const { error } = await supabase
          .from('orders')
          .update({ status: 'Departed Farm' })
          .eq('id', orderId)

        if (error) throw error
      } 
      else if (newStatus === 'Delivered - Payment Partially Collected') {
        const order = orders.find(o => o.id === orderId)
        if (order) {
          // Fetch fresh order data with final weights from database
          const { data: freshOrder, error } = await supabase
            .from('orders')
            .select(`
              *,
              customers(*),
              order_items(*, products(*)),
              assigned_user:users!orders_assigned_to_fkey(username)
            `)
            .eq('id', orderId)
            .single()
          
          if (!error && freshOrder) {
            setCurrentOrderForPayment(freshOrder as Order)
          } else {
            setCurrentOrderForPayment(order)
          }
          
          setPaymentCollectedAmount('')
          setAllowPartialPayment(true)
          setPaymentMethod(null)
          setPaymentError(null)
          setIsSubsequentPayment(true)
          setInitialPaymentStatus('partial')
          setShowPaymentConfirmationModal(true)
          setProcessing(false)
          return
        }
      }
      else if (newStatus === 'Delivered - Payment Not Collected') {
        const order = orders.find(o => o.id === orderId)
        if (order) {
          // Fetch fresh order data with final weights from database
          const { data: freshOrder, error } = await supabase
            .from('orders')
            .select(`
              *,
              customers(*),
              order_items(*, products(*)),
              assigned_user:users!orders_assigned_to_fkey(username)
            `)
            .eq('id', orderId)
            .single()
          
          if (!error && freshOrder) {
            setCurrentOrderForPayment(freshOrder as Order)
          } else {
            setCurrentOrderForPayment(order)
          }
          
          setPaymentCollectedAmount(0)
          setPaymentMethod('Net')
          setAllowPartialPayment(false)
          setPaymentError(null)
          setIsSubsequentPayment(false)
          setInitialPaymentStatus('no_payment')
          setShowPaymentConfirmationModal(true)
          setProcessing(false)
          return
        }
      }
      else if (newStatus === 'Delivered') {
        const order = orders.find(o => o.id === orderId)
        if (order) {
          // Fetch fresh order data with final weights from database
          const { data: freshOrder, error } = await supabase
            .from('orders')
            .select(`
              *,
              customers(*),
              order_items(*, products(*)),
              assigned_user:users!orders_assigned_to_fkey(username)
            `)
            .eq('id', orderId)
            .single()
          
          const orderToUse = (!error && freshOrder) ? freshOrder as Order : order
          const totalAmount = orderToUse.total_amount || getOrderTotal(orderToUse)
          
          setCurrentOrderForPayment(orderToUse)
          setPaymentCollectedAmount(totalAmount)
          setAllowPartialPayment(true)
          setPaymentMethod(null)
          setPaymentError(null)
          setIsSubsequentPayment(false)
          setInitialPaymentStatus('full')
          setShowPaymentConfirmationModal(true)
          setProcessing(false)
          return
        }
      }
      else if (newStatus === 'Security Checked') {
        const order = orders.find(o => o.id === orderId)
        if (order) {
          // Fetch fresh order data so not_available flags reflect the latest
          // Order Manager changes instead of the potentially stale in-memory list.
          const { data: freshOrder, error: freshError } = await supabase
            .from('orders')
            .select(`
              *,
              customers(*),
              order_items(*, products(*, categories(*))),
              assigned_user:users!orders_assigned_to_fkey(username)
            `)
            .eq('id', orderId)
            .single()

          const orderToUse = (!freshError && freshOrder) ? freshOrder as Order : order
          setSelectedOrderForSecurityCheck(orderToUse)
          setShowSecurityCheckModal(true)
          setProcessing(false)
          return
        }
      }
      else {
        const updateData: any = { status: newStatus }

        if (newStatus === 'Completed') {
          updateData.completed_by = user.id
          updateData.completed_at = new Date().toISOString()
        }

        if (newStatus === 'Security Check Incomplete') {
          const order = orders.find(o => o.id === orderId)
          if (order) {
            setSelectedOrderForSecurity(order)
            
            if (order.security_check_notes) {
              try {
                const parsedNotes = JSON.parse(order.security_check_notes)
                if (parsedNotes.reasons && Array.isArray(parsedNotes.reasons)) {
                  setSelectedReasons(parsedNotes.reasons)
                }
                if (parsedNotes.customNote) {
                  setSecurityNotes(parsedNotes.customNote)
                }
              } catch (error) {
                setSecurityNotes(order.security_check_notes)
                setSelectedReasons([])
              }
            } else {
              setSecurityNotes('')
              setSelectedReasons([])
            }
            
            setShowSecurityModal(true)
            setProcessing(false)
            return
          }
        }

        if (newStatus === 'Security Check Bypassed Due to Off Hours') {
          updateData.security_check_status = 'bypassed'
          const bypassNote = {
            bypassed: true,
            reason: 'Bypassed by Security Guard',
            timestamp: new Date().toISOString(),
            bypassedBy: user.id,
            note: 'Security check was bypassed by authorized security personnel'
          }
          updateData.security_check_notes = JSON.stringify(bypassNote)
        }

        const { error } = await supabase
          .from('orders')
          .update(updateData)
          .eq('id', orderId)

        if (error) throw error
      }

      await fetchOrders()
    } catch (error) {
      console.error('Error updating order status:', error)
      alert('Failed to update order status')
    } finally {
      setProcessing(false)
    }
  }

  const handleSecurityCheckConfirm = async (
    orderId: string,
    updatedQuantities: { itemId: string; actualQuantity: number }[],
    notes: string
  ) => {
    setSecurityCheckLoading(true)
    try {
      console.log("Updating order items with quantities:", updatedQuantities)
      const itemUpdates = updatedQuantities.map(async (item) => {
        const { error: itemError } = await supabase
          .from('order_items')
          .update({ actual_quantity_after_security_check: item.actualQuantity })
          .eq('id', item.itemId)
        if (itemError) {
          console.error('Supabase error updating order item:', itemError);
          throw itemError;
        }
      })
      await Promise.all(itemUpdates)

      const { error: orderError } = await supabase
        .from('orders')
        .update({
          status: 'Security Checked',
          security_check_status: 'completed',
          security_check_notes: notes,
        })
        .eq('id', orderId)

      if (orderError) {
        console.error('Supabase error updating order status:', orderError);
        throw orderError;
      }

      alert('Order successfully marked as Security Checked with updated quantities!')
      fetchOrders()
      setShowSecurityCheckModal(false)
      setSelectedOrderForSecurityCheck(null)
    } catch (error: any) {
      console.error('Error confirming security check:', error)
      alert(`Failed to confirm security check: ${error.message || 'Unknown error'}`)
      throw error
    } finally {
      setSecurityCheckLoading(false)
    }
  }

  // Change 1: Update handleConfirmPayment function signature
  const handleConfirmPayment = async (
    orderId: string, 
    method: 'Net' | 'Cash' | 'Cheque' | null,
    newlyCollectedAmount: number,
    isSubsequent: boolean,
    intendedStatus: Order['status'],
    chequeNumber?: string,
    chequeDate?: string,
    finalDeliveryWeightsData?: Record<string, number>,
    bagWeightsData?: Record<string, number>,
    bagWeightUnitsData?: Record<string, 'g' | 'kg'>
  ): Promise<string> => {
    setProcessingPayment(true)
    setIsSubsequentPayment(isSubsequent)
    setPaymentError(null)
    
    const paymentReceiptNo = generatePaymentReceiptNo();
    
    try {
      const orderToUpdate = orders.find(o => o.id === orderId);
      if (!orderToUpdate || orderToUpdate.total_amount === undefined) {
        throw new Error('Order not found or total amount is missing.')
      }
      
      // Recalculate total based on final delivery weights if provided
      let recalculatedTotal = orderToUpdate.total_amount
      let recalculatedVatAmount = orderToUpdate.vat_amount

      if (finalDeliveryWeightsData && Object.keys(finalDeliveryWeightsData).length > 0) {
        recalculatedTotal = calculateOrderTotalWithFinalWeights(orderToUpdate, finalDeliveryWeightsData)
        
        // Recalculate VAT amount
        if (orderToUpdate.is_vat_applicable) {
          const subtotal = recalculatedTotal / 1.18 // Remove VAT to get subtotal
          recalculatedVatAmount = recalculatedTotal - subtotal
        } else {
          recalculatedVatAmount = 0
        }
      }

      const currentCollected = orderToUpdate.collected_amount || 0;
      const newTotalCollectedAmount = currentCollected + newlyCollectedAmount;

      const finalPaymentStatus = newlyCollectedAmount === 0 ? 'unpaid' : (newTotalCollectedAmount >= recalculatedTotal ? 'fully_paid' : 'partially_paid');
      let newOrderStatus: Order['status'];
      
      if (newlyCollectedAmount === 0) {
        newOrderStatus = 'Delivered - Payment Not Collected';
        method = null;
      } else if (finalPaymentStatus === 'fully_paid') {
        newOrderStatus = 'Delivered';
      } else if (finalPaymentStatus === 'partially_paid') {
        newOrderStatus = 'Delivered - Payment Partially Collected';
      } else {
        newOrderStatus = 'Delivered';
      }

      const { data: updatedOrder, error: updateError } = await supabase
        .from('orders')
        .update({
          status: newOrderStatus,
          payment_status: finalPaymentStatus,
          collected_amount: newTotalCollectedAmount,
          payment_method: method,
          completed_at: new Date().toISOString(),
          completed_by: user?.id,
          total_amount: recalculatedTotal, // Update with recalculated total
          vat_amount: recalculatedVatAmount, // Update with recalculated VAT
        })
        .eq('id', orderId)
        .select('receipt_no')
        .single()

      if (updateError) throw updateError
      if (!updatedOrder || !updatedOrder.receipt_no) {
        throw new Error('Failed to get receipt number after update.')
      }

      if (newlyCollectedAmount > 0) {
        const { error: paymentInsertError } = await supabase
          .from('order_payments')
          .insert({
            order_id: orderId,
            amount: newlyCollectedAmount,
            payment_method: method || 'Cash',
            receipt_no: paymentReceiptNo,
            collected_by: user?.id,
            cheque_number: method === 'Cheque' ? chequeNumber : null,
            cheque_date: method === 'Cheque' ? chequeDate : null,
          });
        
        if (paymentInsertError) {
          console.error('Error inserting into order_payments:', paymentInsertError);
        }
      }

      // Update final delivery weights in order_items
      if (finalDeliveryWeightsData && Object.keys(finalDeliveryWeightsData).length > 0) {
        for (const [itemId, weight] of Object.entries(finalDeliveryWeightsData)) {
          const { error: updateItemError } = await supabase
            .from('order_items')
            .update({ final_delivery_weight_kg: weight })
            .eq('id', itemId)
          
          if (updateItemError) {
            console.error('Error updating final delivery weight for item:', itemId, updateItemError)
          }
        }
      }

      // Change 2: Add bag weight saving logic after final delivery weight update
      // Update bag weights in order_items
      if (bagWeightsData && Object.keys(bagWeightsData).length > 0) {
        for (const [itemId, bagWeight] of Object.entries(bagWeightsData)) {
          if (bagWeight > 0) {
            const bagWeightUnit = bagWeightUnitsData?.[itemId] || 'kg';
            const { error: updateBagWeightError } = await supabase
              .from('order_items')
              .update({ 
                bag_weight: bagWeight,
                bag_weight_unit: bagWeightUnit
              })
              .eq('id', itemId)
            
            if (updateBagWeightError) {
              console.error('Error updating bag weight for item:', itemId, updateBagWeightError)
            }
          }
        }
      }

      const updatedOrderForPrint = {
        ...orderToUpdate,
        collected_amount: newTotalCollectedAmount,
        payment_status: finalPaymentStatus,
        receipt_no: updatedOrder.receipt_no,
        total_amount: recalculatedTotal, // Add recalculated total
        vat_amount: recalculatedVatAmount, // Add recalculated VAT
      };
      
      const previouslyCollectedForPrint = currentCollected;
      const remainingBalanceForPrint = recalculatedTotal - newTotalCollectedAmount;

      // Send tax invoice email when order is marked as any Delivered status (VAT orders only) (Change 2)
      const deliveredStatuses = ['Delivered', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected'];
      if (
        deliveredStatuses.includes(newOrderStatus) &&
        orderToUpdate.is_vat_applicable &&
        orderToUpdate.customers?.email
      ) {
        let invoiceNo = '';
        try {
          // Re-fetch the order with updated totals so the invoice number is correct
          const { data: freshOrderForInvoice } = await supabase
            .from('orders')
            .select(`*, customers(*), order_items(*, products(*, categories(*))), assigned_user:users!orders_assigned_to_fkey(username)`)
            .eq('id', orderId)
            .single();

          const orderForInvoice = freshOrderForInvoice || {
            ...orderToUpdate,
            total_amount: recalculatedTotal,
            vat_amount: recalculatedVatAmount,
          };

          invoiceNo = (await getOrCreateTaxInvoiceNo(orderForInvoice)) || '';

          const deliveryDateForEmail = orderToUpdate.delivery_date
            ? formatDate(orderToUpdate.delivery_date)
            : formatDate(new Date());

          // FIX 6: Filter out not_available items from invoice email items
          const invoiceEmailItems = (orderForInvoice.order_items || []).filter((item: any) => !item.not_available).map((item: any) => {
            const price = item.price || 0;
            // Raw kg quantity — priority: passed-in finalDeliveryWeights > DB final_delivery_weight_kg > loaded_quantity > quantity
            const rawQtyKg = (finalDeliveryWeightsData && finalDeliveryWeightsData[item.id] > 0)
              ? finalDeliveryWeightsData[item.id]
              : (item.final_delivery_weight_kg || item.loaded_quantity || item.quantity || 0);
            // Convert kg to billing units (e.g. Packs) using the same helper used everywhere else
            const billingQty = getBillingQuantity(rawQtyKg, item);
            return {
              productName: item.products?.name || '',
              quantity: billingQty,
              unitType: item.products?.unit_type || 'Kg',
              price,
              amount: billingQty * price,
            };
          });


          const orderForPdf = {
            ...orderForInvoice,
            taxInvoiceNo: invoiceNo,
            total_amount: recalculatedTotal,
            vat_amount: recalculatedVatAmount,
          };

          let pdfDownloadUrl = '';
          try {
            pdfDownloadUrl = await uploadTaxInvoicePDFAndGetUrl(orderForPdf, supabase);
          } catch (uploadErr) {
            console.warn('Tax invoice PDF upload failed, email will be sent without download link:', uploadErr);
          }

          sendTaxInvoiceEmailJS({
            customerEmail: orderToUpdate.customers.email,
            customerName: orderToUpdate.customers.name,
            orderDisplayId: orderToUpdate.order_display_id,
            invoiceNo,
            deliveryDate: deliveryDateForEmail,
            orderItems: invoiceEmailItems,
            totalExVat: recalculatedTotal - recalculatedVatAmount,
            vatAmount: recalculatedVatAmount,
            totalIncVat: recalculatedTotal,
            paymentMethod: method || 'N/A',
            customerTIN: orderToUpdate.customers.tin_number || undefined,
            customerAddress: orderToUpdate.customers.address || undefined,
            customerPlaceOfSupply: orderToUpdate.customers.place_of_supply || orderToUpdate.customers.address || undefined,
            customerPhone: orderToUpdate.customers.phone_number || undefined,
            pdfDownloadUrl,
          }).then(result => {
            if (result.success) {
              showEmailToast('Tax invoice emailed to customer successfully.', 'success');
            } else {
              showEmailToast('Tax invoice email could not be sent.', 'warning');
            }
          });

        } catch (invoiceErr) {
          console.error('[SalesOrders] Failed to send tax invoice email on delivery:', invoiceErr);
          showEmailToast('Tax invoice email could not be sent.', 'warning');
        }
      }

      console.log('=== Attempting to send bill email ===')
      
      if (orderToUpdate.customers.email) {
        // FIX 7: Filter out not_available items from payment email
        const emailData = {
          customerEmail: orderToUpdate.customers.email,
          customerName: orderToUpdate.customers.name,
          orderDisplayId: orderToUpdate.order_display_id || 'N/A',
          receiptNo: updatedOrder.receipt_no,
          totalAmount: recalculatedTotal, // Use recalculated total
          paymentMethod: method || 'N/A',
          orderItems: orderToUpdate.order_items.filter(item => !item.not_available).map(item => ({
            productName: item.products.name,
            quantity: finalDeliveryWeightsData && finalDeliveryWeightsData[item.id] > 0 
              ? finalDeliveryWeightsData[item.id] 
              : item.quantity,
            price: item.price,
            total: finalDeliveryWeightsData && finalDeliveryWeightsData[item.id] > 0 
              ? finalDeliveryWeightsData[item.id] * item.price 
              : item.quantity * item.price,
            isFinalDeliveryWeight: finalDeliveryWeightsData && finalDeliveryWeightsData[item.id] > 0
          })),
          orderDate: formatDate(orderToUpdate.created_at),
          salesRepName: orderToUpdate.assigned_user?.username || 'N/A',
          vehicleNumber: orderToUpdate.vehicle_number,
          orderId: orderToUpdate.id,
          subTotal: recalculatedTotal - recalculatedVatAmount,
          vatAmount: recalculatedVatAmount,
          isVatApplicable: orderToUpdate.is_vat_applicable || false,
          transactionAmount: newlyCollectedAmount,
          previouslyCollected: previouslyCollectedForPrint,
          remainingBalance: recalculatedTotal - newTotalCollectedAmount,
          finalDeliveryWeights: finalDeliveryWeightsData || {}
        }

        console.log('Sending email with data:', emailData)
        
        const emailResult = await sendBillEmail(emailData)
        
        if (emailResult.success) {
          console.log('✅ Email sent successfully')
          alert('Payment confirmed and receipt email sent to customer!')
        } else {
          console.error('❌ Email send failed:', emailResult.error)
          alert(`Payment confirmed, but email failed to send: ${emailResult.error}`)
        }
      } else {
        console.warn('⚠️ No customer email found, skipping email send')
        alert('Payment confirmed! Note: No email address found for customer.')
      }

      return paymentReceiptNo;
    } catch (err: any) {
      console.error('Error confirming payment:', err)
      setPaymentError(err.message || 'Failed to confirm payment.')
      throw err
    } finally {
      setProcessingPayment(false)
    }
  }

  const handleBypassSecurityCheck = async (orderId: string) => {
    if (!user || user.role !== 'Security Guard') return
    
    setProcessing(true)
    try {
      const bypassNote = {
        bypassed: true,
        reason: 'Bypassed by Security Guard',
        timestamp: new Date().toISOString(),
        bypassedBy: user.id,
        note: 'Security check was bypassed by authorized security personnel'
      }

      const { error } = await supabase
        .from('orders')
        .update({
          status: 'Security Check Bypassed Due to Off Hours',
          security_check_status: 'bypassed',
          security_check_notes: JSON.stringify(bypassNote)
        })
        .eq('id', orderId)

      if (error) throw error

      alert('Security check bypassed successfully.')
      await fetchOrders()
    } catch (error) {
      console.error('Error bypassing security check:', error)
      alert('Failed to bypass security check. Please try again.')
    } finally {
      setProcessing(false)
    }
  }

  // Updated handlePrintBill with all 9 changes
  const handlePrintBill = async (
    order: Order,
    paymentMethod: 'Net' | 'Cash' | 'Cheque' | null,
    receiptNo: string,
    transactionAmount: number,
    previouslyCollected: number,
    totalCollected: number,
    remainingBalance: number,
    paymentStatusText?: string,
    subtotal?: number,
    discountAmount?: number,
    vatAmount?: number,
    grandTotal?: number,
    finalDeliveryWeights?: Record<string, number>,
    bagWeights?: Record<string, number>,
    bagWeightUnits?: Record<string, 'g' | 'kg'>
  ) => {
    try {
      // Determine if mobile/tablet and use mPrint
      const isMobile = isMobileOrTablet();
      
      // Fetch tax invoice number for this order (if any)
      let taxInvoiceNo: string | null = null;
      try {
        const { data: existingInvoice } = await supabase
          .from('tax_invoices')
          .select('tax_invoice_no')
          .eq('order_id', order.id)
          .maybeSingle();
        taxInvoiceNo = existingInvoice?.tax_invoice_no || null;
      } catch (err) {
        console.warn('Could not fetch tax invoice number for bill:', err);
      }
      
      // Recalculate totals if final delivery weights are provided
      let totalAmount = grandTotal || order.total_amount || getOrderTotal(order);
      let vatAmountValue = vatAmount || order.vat_amount || 0;
      let subtotalValue = subtotal || (totalAmount - vatAmountValue);
  
      if (finalDeliveryWeights && Object.keys(finalDeliveryWeights).length > 0) {
        let newSubtotal = 0;
        // Change 2 — Filter not_available from bill total recalculation
        order.order_items.filter(item => !item.not_available).forEach(item => {
          const quantity = finalDeliveryWeights[item.id] > 0 
            ? finalDeliveryWeights[item.id] 
            : item.quantity;
          const discountFactor = item.discount ? (1 - item.discount / 100) : 1;
          newSubtotal += (getBillingQuantity(quantity, item) * item.price * discountFactor);
        });
        
        subtotalValue = newSubtotal;
        
        if (order.is_vat_applicable) {
          vatAmountValue = newSubtotal * 0.18;
          totalAmount = newSubtotal + vatAmountValue;
        } else {
          totalAmount = newSubtotal;
        }
      }

      const isSecurityGuard = user?.role === 'Security Guard';
      
      // Generate order items body
      // Change 3 — Filter not_available from bill ORDER ITEMS body
      const billableItems = order.order_items.filter(item => !item.not_available);
      const totalBagWeight = billableItems.reduce((sum, item) => sum + (item.bag_weight || 0), 0);
      const orderItemsBody = billableItems.map((item, index) => {
        // FIX: Convert raw Kg to billing units (Packs) for display quantity
        const displayQuantity = finalDeliveryWeights && finalDeliveryWeights[item.id] > 0 
          ? getBillingQuantity(finalDeliveryWeights[item.id], item)
          : item.quantity;
        const itemTotal = finalDeliveryWeights && finalDeliveryWeights[item.id] > 0 
          ? (getBillingQuantity(finalDeliveryWeights[item.id], item) * item.price).toFixed(2)
          : (getBillingQuantity(item.quantity, item) * item.price).toFixed(2);
        const productId = item.products.product_id || item.products.sku || item.products?.id || 'N/A';
        const isLastItem = index === billableItems.length - 1;
        
        // CHANGE 1: Updated order items body
        return `
          <div style="margin-bottom: 6px; padding-bottom: 4px; ${!isLastItem ? 'border-bottom: 1px solid #000;' : ''}">
            <div style="font-weight: bold; font-size: 12px;">${item.products.name}</div>
            <div style="font-size: 10px;">ID: ${productId}</div>
            ${item.bag_weight && item.bag_weight > 0 ? `<div style="font-size: 10px; margin-top: 1px;"> Bag Weight: ${formatBagWeight(item.bag_weight)} </div>` : ''}
            <div style="display: flex; justify-content: space-between; font-size: 11px; margin-top: 1px;">
              <span>${displayQuantity} ${item.products.unit_type || 'Kg'} x ${formatCurrency(item.price)}</span>
              <strong style="text-align: right;">${formatCurrency(parseFloat(itemTotal))}</strong>
            </div>
          </div>
        `;
      }).join('');

      // UNIFIED VERSION - Single 80mm layout for both mobile and desktop
      // CHANGE 2: Updated body tag
      const billHtml = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="UTF-8">
          </head>
          <body style="font-family: 'Courier New', Courier, monospace; margin: 0; padding: 10px; background: white; color: #000; font-size: 12px; line-height: 1.5; width: 80mm; box-sizing: border-box;">

            <div style="width: 80mm; margin: 0; padding: 0;">
              <!-- CHANGE 3: Updated header section -->
              <div style="text-align: center; margin-bottom: 10px; border-bottom: 1px solid #000; padding-bottom: 8px;">
                <h1 style="font-size: 18px; font-weight: bold; margin: 0 0 2px 0; letter-spacing: 1px;">WEEHENA FARMS</h1>
                <p style="margin: 0 0 6px 0; font-size: 11px;">A Taste with Quality</p>
                <div style="font-size: 12px; font-weight: bold; letter-spacing: 1px; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 3px 0; margin: 6px 0;">SALES ORDER</div>
                <p style="font-size: 14px; font-weight: bold; margin: 4px 0; letter-spacing: 0.5px;">SALES INVOICE</p>
                <p style="font-size: 11px; margin: 2px 0;">Date: ${formatDate(order.created_at)}</p>
                <p style="font-size: 11px; margin: 2px 0;">Invoice No: <span style="font-weight: bold;">${receiptNo}</span></p>
                ${taxInvoiceNo ? `<p style="font-size: 11px; margin: 2px 0;">Tax Invoice No: <span style="font-weight: bold;">${taxInvoiceNo}</span></p>` : ''}
              </div>

              <!-- CHANGE 4: Updated BILL TO section -->
              <div style="margin-bottom: 8px; font-size: 11px; line-height: 1.6;">
                <p style="font-size: 11px; font-weight: bold; margin: 0 0 3px 0; border-bottom: 1px solid #000; padding-bottom: 2px;">BILL TO:</p>
                <div style="margin: 2px 0; font-weight: bold; font-size: 12px;">${order.customers.name}</div>
                <div style="margin: 2px 0;">${order.customers.address}</div>
                <div style="margin: 2px 0;">Phone: ${order.customers.phone_number}</div>
                ${order.customers.email ? `<div style="margin: 2px 0;">Email: ${order.customers.email}</div>` : ''}
                ${order.customers.vat_status === 'VAT' ? `<div style="margin: 2px 0;">VAT Status: ${order.customers.vat_status}</div>` : ''}
                ${order.customers.vat_status === 'VAT' && order.customers.tin_number ? `<div style="margin: 2px 0;">TIN: ${order.customers.tin_number}</div>` : ''}
              </div>

              <!-- CHANGE 5: Updated ORDER DETAILS section -->
              <div style="margin-bottom: 8px; font-size: 11px; line-height: 1.6;">
                <p style="font-size: 11px; font-weight: bold; margin: 0 0 3px 0; border-bottom: 1px solid #000; padding-bottom: 2px;">ORDER DETAILS:</p>
                <div style="margin: 2px 0;">Order ID: <span style="font-weight: bold;">${order.order_display_id}</span></div>
                <div style="margin: 2px 0;">Payment: <span style="font-weight: bold;">${paymentMethod === null ? 'N/A' : paymentMethod}</span></div>
                <div style="margin: 2px 0;">Sales Rep: <span style="font-weight: bold;">${order.assigned_user?.username || 'N/A'}</span></div>
                ${order.vehicle_number ? `<div style="margin: 2px 0;">Vehicle No: <span style="font-weight: bold;">${order.vehicle_number}</span></div>` : ''}
              </div>

              <!-- CHANGE 6: Updated ORDER ITEMS heading + column headers -->
              <div style="margin-bottom: 10px;">
                <p style="font-size: 11px; font-weight: bold; margin: 0 0 4px 0; border-bottom: 1px solid #000; padding-bottom: 2px;">ORDER ITEMS:</p>
                <div style="display: flex; justify-content: space-between; font-size: 11px; font-weight: bold; border-bottom: 1px solid #000; padding-bottom: 3px; margin-bottom: 4px;">
                  <span style="text-decoration: underline; flex: 2;">Item</span>
                  <span style="text-decoration: underline; text-align: center; flex: 1;">Qty</span>
                  <span style="text-decoration: underline; text-align: right; flex: 1;">Price</span>
                </div>
                ${orderItemsBody}
                
                <!-- CHANGE 7: Updated Subtotal / VAT / Grand Total block -->
                <div style="margin-top: 6px; border-top: 1px solid #000; padding-top: 4px;">
                  <div style="display: flex; justify-content: space-between; margin: 2px 0; font-size: 11px;">
                    <span>Subtotal:</span>
                    <span style="text-align: right;">${formatCurrency(subtotalValue)}</span>
                  </div>
                  ${order.is_vat_applicable ? `
                    <div style="display: flex; justify-content: space-between; margin: 2px 0; font-size: 11px;">
                      <span>VAT (18%):</span>
                      <span style="text-align: right;">${formatCurrency(vatAmountValue)}</span>
                    </div>
                  ` : ''}
                  <div style="display: flex; justify-content: space-between; margin: 4px 0; padding: 4px 0; border-top: 1px solid #000; border-bottom: 1px solid #000; font-size: 14px; font-weight: bold;">
                    <span>GRAND TOTAL:</span>
                    <span style="text-align: right;">${formatCurrency(totalAmount)}</span>
                  </div>
                </div>
              </div>

              <!-- CHANGE 8: Updated Payment Summary box -->
              <div style="margin-bottom: 10px; padding: 4px 0; border-top: 1px solid #000; border-bottom: 1px solid #000;">
                <p style="font-size: 11px; font-weight: bold; margin: 0 0 4px 0; text-align: center;">PAYMENT SUMMARY</p>
                ${previouslyCollected > 0 ? `
                  <div style="display: flex; justify-content: space-between; margin: 2px 0; font-size: 11px;">
                    <span>Previously Collected:</span>
                    <span style="text-align: right;">${formatCurrency(previouslyCollected)}</span>
                  </div>
                ` : ''}
                ${transactionAmount > 0 ? `
                  <div style="display: flex; justify-content: space-between; margin: 2px 0; font-size: 11px;">
                    <span>Collected This Transaction:</span>
                    <span style="text-align: right;">${formatCurrency(transactionAmount)}</span>
                  </div>
                ` : ''}
                ${totalCollected > 0 ? `
                  <div style="display: flex; justify-content: space-between; margin: 2px 0; font-size: 11px;">
                    <span>Total Collected:</span>
                    <span style="text-align: right;">${formatCurrency(totalCollected)}</span>
                  </div>
                ` : ''}
                ${remainingBalance > 0 ? `
                  <div style="display: flex; justify-content: space-between; margin: 4px 0; font-size: 12px; font-weight: bold; border-top: 1px solid #000; padding-top: 3px;">
                    <span>Remaining Balance:</span>
                    <span style="text-align: right;">${formatCurrency(remainingBalance)}</span>
                  </div>
                ` : ''}
                ${paymentStatusText === 'Payment Not Collected' ? `
                  <div style="text-align: center; padding: 4px; margin: 6px 0 0 0; font-size: 12px; font-weight: bold; border: 1px solid #000;">
                    PAYMENT NOT COLLECTED
                  </div>
                ` : ''}
              </div>

              ${totalBagWeight > 0 ? `
                <div style="margin-bottom: 8px; padding: 4px 0; border-top: 1px solid #000; font-size: 11px; font-weight: bold;">
                  <div style="display: flex; justify-content: space-between;">
                    <span>Total Bag Weight:</span>
                    <span>${formatBagWeight(totalBagWeight)}</span>
                  </div>
                </div>
              ` : ''}

              <div style="margin-bottom: 10px; padding-top: 28px; font-size: 11px;">
                <p style="margin: 0 0 4px 0; font-weight: bold;">Signature:</p>
                <p style="margin: 0; letter-spacing: 1px;">..............................</p>
              </div>

              <!-- CHANGE 9: Updated Footer -->
              <div style="text-align: center; font-size: 10px; padding-top: 8px; margin-top: 8px; border-top: 1px solid #000; line-height: 1.6;">
                <p style="margin: 2px 0;">Thank you for your business!</p>
                <p style="margin: 2px 0;">Weehena Farm - Quality Poultry Products</p>
                <p style="margin: 4px 0 0 0; font-size: 10px;">
                  Printed: ${formatDate(new Date())} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
                <p style="margin: 2px 0 0 0; font-size: 9px;">
                  Powered By Quadexa
                </p>
              </div>
            </div>
          </body>
        </html>
      `;
  
      // ROUTE: Mobile/Tablet goes to mPrint, Desktop uses local print
      if (isMobile) {
        // Mobile/Tablet: Generate PDF and redirect to mPrint
        try {
          // Step 1: Validate HTML before PDF generation
          const htmlValidation = validateAndPrepareHTML(billHtml);
          if (!htmlValidation.isValid) {
            console.error('[Print Mobile] HTML validation failed:', htmlValidation.errors);
            alert('Bill content is invalid. Please try again.');
            return;
          }
  
          console.log('[Print Mobile] Starting PDF generation for mobile device');
          
          // Step 2: Generate PDF
          const pdfBlob = await generateBillPDF(billHtml, `bill-${receiptNo}`);
          
          // Step 3: Validate PDF blob
          const pdfValidation = validatePDFBlob(pdfBlob);
          if (!pdfValidation.isValid) {
            console.warn('[Print Mobile] PDF validation warning:', pdfValidation.reason);
            // If PDF is blank, fallback to local print instead
            if (pdfValidation.sizeKb < 8) {
              console.log('[Print Mobile] PDF appears blank, falling back to local print');
              const printWindow = window.open('', '_blank', 'width=380,height=600');
              if (printWindow) {
                printWindow.document.write(billHtml);
                printWindow.document.close();
                setTimeout(() => {
                  printWindow.focus();
                  printWindow.print();
                  setTimeout(() => {
                    printWindow.close();
                  }, 500);
                }, 500);
              }
              return;
            }
          }
  
          console.log('[Print Mobile] PDF generated successfully, size:', pdfValidation.sizeKb, 'KB');
          
          // Step 4: Track print method in database
          try {
            await supabase
              .from('orders')
              .update({ bill_print_method: 'mprint' })
              .eq('id', order.id);
          } catch (err) {
            console.warn('Warning: Could not update print method:', err);
          }
  
          // Step 5: Optional - Log to print_history table
          try {
            await supabase
              .from('print_history')
              .insert({
                order_id: order.id,
                print_method: 'mprint',
                printed_by: user?.id,
                device_type: 'mobile_or_tablet'
              });
          } catch (err) {
            console.warn('Warning: Could not log print history:', err);
          }
  
          // Step 6: Download the PDF which will trigger mPrint app on mobile
          downloadBillForMprint(pdfBlob, `bill-${receiptNo}`);
          
          alert('Bill PDF is ready. Opening mPrint app to print...');
        } catch (error) {
          console.error('[Print Mobile] Error:', error);
          alert('Failed to generate bill PDF. Using local print as fallback.');
          
          // Fallback to local print on any error
          const printWindow = window.open('', '_blank', 'width=380,height=600');
          if (printWindow) {
            printWindow.document.write(billHtml);
            printWindow.document.close();
            setTimeout(() => {
              printWindow.focus();
              printWindow.print();
              setTimeout(() => {
                printWindow.close();
              }, 500);
            }, 500);
          }
        }
      } else {
        // Desktop: Use existing print window behavior
        const printWindow = window.open('', '_blank', 'width=380,height=600');
        if (printWindow) {
          printWindow.document.write(billHtml);
          
          printWindow.document.close();
  
          setTimeout(() => {
            printWindow.focus();
            printWindow.print();
            
            // Track print method - using async IIFE to handle async operations
            (async () => {
              try {
                await supabase
                  .from('orders')
                  .update({ bill_print_method: 'local_print' })
                  .eq('id', order.id);
              } catch (err) {
                console.warn('Warning: Could not update print method:', err);
              }
            })();
  
            setTimeout(() => {
              printWindow.close();
            }, 500);
          }, 500);
        } else {
          alert('Please allow pop-ups to print the bill.');
        }
      }
    } catch (error) {
      console.error('Error in handlePrintBill:', error);
      alert('An error occurred while preparing the bill. Please try again.');
    }
  };
  
  const handleSecurityCheck = async (orderId: string, status: 'completed' | 'incomplete') => {
    if (!user || user.role !== 'Security Guard') return
    
    if (status === 'incomplete') {
      if (selectedReasons.length === 0 && !securityNotes.trim()) {
        alert('Please select at least one reason or provide custom notes for incomplete orders')
        return
      }
    }
    
    setProcessing(true)
    try {
      const securityStatus = status === 'completed' ? 'Security Checked' : 'Security Check Incomplete'
      
      const updateData: any = { 
        security_check_status: status,
        status: securityStatus
      }
      
      if (status === 'incomplete') {
        const securityData = {
          reasons: selectedReasons,
          customNote: securityNotes.trim()
        }
        updateData.security_check_notes = JSON.stringify(securityData)
      } else {
        updateData.security_check_notes = null
      }

      const { error } = await supabase
        .from('orders')
        .update(updateData)
        .eq('id', orderId)
      if (error) throw error

      setShowSecurityModal(false)
      setSelectedOrderForSecurity(null)
      setSecurityNotes('')
      setSelectedReasons([])
      await fetchOrders()
    } catch (error) {
      console.error('Error updating security check:', error)
      alert('Failed to update security check')
    } finally {
      setProcessing(false)
    }
  }

  const handleReasonChange = (reason: string) => {
    setSelectedReasons(prev => 
      prev.includes(reason) 
        ? prev.filter(r => r !== reason)
        : [...prev, reason]
    )
  }

  const handleOpenReturnModal = (item: OrderItem) => {
    setSelectedOrderItem(item)
    
    // Calculate balance quantity: Loaded Quantity - Final Delivery Weight - Already Returned
    const loadedQty = item.loaded_quantity || item.quantity;
    //const deliveredQty = item.final_delivery_weight_kg || loadedQty;
    const deliveredQty = item.final_delivery_weight_kg ?? 0;
    const alreadyReturned = item.returned_quantity || 0;
    const balanceQty = loadedQty - deliveredQty - alreadyReturned;
    
    setReturnQuantity(balanceQty > 0 ? balanceQty : 0)
    setReturnReason('')
    setShowReturnModal(true)
  }

  const handleProcessReturn = async () => {
    if (!selectedOrderItem || !user) return alert('Missing required information for return')
    if (returnQuantity <= 0) return alert('Return quantity must be greater than 0')
    if (!returnReason.trim()) return alert('Please provide a reason for the return')
  
    // Calculate balance quantity: Loaded Quantity - Final Delivery Weight - Already Returned
    const loadedQty = selectedOrderItem.loaded_quantity || selectedOrderItem.quantity;
    //const deliveredQty = selectedOrderItem.final_delivery_weight_kg || loadedQty;
    const deliveredQty = selectedOrderItem.final_delivery_weight_kg ?? 0;
    const alreadyReturned = selectedOrderItem.returned_quantity || 0;
    const availableToReturn = loadedQty - deliveredQty - alreadyReturned;
    
    if (returnQuantity > availableToReturn) {
      return alert(`Cannot return ${returnQuantity}. Only ${availableToReturn} available to return (Loaded: ${loadedQty}, Delivered: ${deliveredQty}, Already Returned: ${alreadyReturned}).`)
    }
  
    setProcessingReturn(true)
    try {
      // Call the new database function to add to sales rep inventory
      const { data: returnResult, error: returnError } = await supabase
        .rpc('process_order_return_to_sales_rep_inventory', {
          p_order_item_id: selectedOrderItem.id,
          p_return_quantity: returnQuantity,
          p_return_reason: returnReason.trim(),
          p_returned_by: user.id
        })
  
      if (returnError) throw returnError
  
      // Parse the result
      const result = returnResult as { success: boolean; error?: string; assignment_item_id?: string; new_returned_quantity?: number }
      
      if (!result.success) {
        throw new Error(result.error || 'Failed to process return')
      }
  
      console.log(`Return processed successfully. Added to My Inventory. Order item returned: ${result.new_returned_quantity}`)
      
      alert(`Successfully returned ${returnQuantity} ${selectedOrderItem.products.unit_type || 'Kg'} of ${selectedOrderItem.products.name} to your inventory!`)
      
      setShowReturnModal(false)
      setSelectedOrderItem(null)
      setReturnQuantity(0)
      setReturnReason('')
      await fetchOrders()
    } catch (error) {
      console.error('Error processing return:', error)
      alert(`Failed to process return: ${error.message || 'Unknown error'}`)
    } finally {
      setProcessingReturn(false)
    }
  }
  
  const openOrderModal = (order: Order) => {
    setSelectedOrder(order)
    setSecurityNotes(order.security_check_notes || '')
    setShowOrderModal(true)
    // Reset tax invoice states when opening order modal
    setSelectedOrderWithInvoice(null)
    setShowTaxInvoiceModal(false)
  }

  const openSecurityModal = (order: Order) => {
    setSelectedOrderForSecurity(order)
    
    if (order.security_check_notes) {
      try {
        const parsedNotes = JSON.parse(order.security_check_notes)
        if (parsedNotes.reasons && Array.isArray(parsedNotes.reasons)) {
          setSelectedReasons(parsedNotes.reasons)
        }
        if (parsedNotes.customNote) {
          setSecurityNotes(parsedNotes.customNote)
        }
      } catch (error) {
        setSecurityNotes(order.security_check_notes)
        setSelectedReasons([])
      }
    } else {
      setSelectedReasons([])
      setSecurityNotes('')
    }
    
    setShowSecurityModal(true)
  }

  // Function to fetch tax invoice number and open modal
  const handleOpenTaxInvoiceModal = async () => {
    if (!selectedOrder) return
    setTaxInvoiceLoading(true)
    try {
      // Only read existing invoice — never create a new one here
      const { data: existingInvoice } = await supabase
        .from('tax_invoices')
        .select('tax_invoice_no')
        .eq('order_id', selectedOrder.id)
        .single()

      const orderWithInvoice = {
        ...selectedOrder,
        taxInvoiceNo: existingInvoice?.tax_invoice_no || null,
      }
      setSelectedOrderWithInvoice(orderWithInvoice)
      setShowTaxInvoiceModal(true)
    } catch (err) {
      console.error('Error fetching tax invoice number:', err)
      // Still open modal — it will show TXN- fallback if no invoice exists
      setSelectedOrderWithInvoice({ ...selectedOrder, taxInvoiceNo: null })
      setShowTaxInvoiceModal(true)
    } finally {
      setTaxInvoiceLoading(false)
    }
  }

  const getFilteredAndSearchedOrders = () => {
    let filtered = orders

    if (searchTerm) {
      const lowerCaseSearchTerm = searchTerm.toLowerCase()
      filtered = filtered.filter(order =>
        order.order_display_id?.toLowerCase().includes(lowerCaseSearchTerm) ||
        order.customers.name.toLowerCase().includes(lowerCaseSearchTerm) ||
        order.purchase_order_id?.toLowerCase().includes(lowerCaseSearchTerm) ||
        order.assigned_user?.username?.toLowerCase().includes(lowerCaseSearchTerm) ||
        order.vehicle_number?.toLowerCase().includes(lowerCaseSearchTerm) ||
        (user?.role !== 'Security Guard' && (order.total_amount || getOrderTotal(order)).toFixed(2).includes(lowerCaseSearchTerm)) ||
        order.status.toLowerCase().includes(lowerCaseSearchTerm)
      )
    }

    return filtered
  }

  const getPendingBalance = (order: Order) => {
    const totalAmount = order.total_amount || getOrderTotal(order)
    const collectedAmount = order.collected_amount || 0
    return totalAmount - collectedAmount
  }

  const renderPaymentStatus = (order: Order) => {
    const paymentStatus = order.payment_status || 'unpaid'
    const pendingBalance = getPendingBalance(order)
    
    let badgeClass = ''
    let statusText = ''
    
    switch (paymentStatus) {
      case 'fully_paid':
        badgeClass = 'bg-green-100 text-green-800'
        statusText = 'Fully Paid'
        break
      case 'partially_paid':
        badgeClass = 'bg-blue-100 text-blue-800'
        statusText = 'Partially Paid'
        break
      case 'unpaid':
      default:
        badgeClass = 'bg-red-100 text-red-800'
        statusText = 'Unpaid'
        break
    }
    
    return (
      <div className="flex flex-col space-y-1">
        <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${badgeClass}`}>
          {statusText}
        </span>
        {paymentStatus === 'partially_paid' && (
          <span className="text-xs text-gray-600">
            Pending: {formatCurrency(pendingBalance)}
          </span>
        )}
      </div>
    )
  }

  const renderSecurityCheckNotes = (notes: string | null | undefined) => {
    if (!notes) {
      return (
        <div className="mt-2 p-3 bg-gray-50 rounded-lg text-sm text-gray-700">
          No notes provided.
        </div>
      )
    }

    try {
      const parsedNotes = JSON.parse(notes)
      
      if (parsedNotes.bypassed) {
        return (
          <div className="mt-2 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
            <div className="flex items-center mb-2">
              <ShieldOff className="w-4 h-4 text-yellow-600 mr-2" />
              <strong className="text-yellow-800">Security Check Bypassed</strong>
            </div>
            <p className="text-sm text-yellow-700 mb-1">{parsedNotes.note}</p>
            <p className="text-xs text-yellow-600">Reason: {parsedNotes.reason}</p>
            <p className="text-xs text-yellow-600">
              Bypassed at: ${new Date(parsedNotes.timestamp).toLocaleString()}
            </p>
            </div>
        )
      }

      return (
        <div className="mt-2 p-3 bg-gray-50 rounded-lg">
          {parsedNotes.reasons && parsedNotes.reasons.length > 0 && (
            <div className="mb-2">
              <strong>Reasons:</strong>
              <ul className="list-disc list-inside mt-1">
                {parsedNotes.reasons.map((reason: string, index: number) => (
                  <li key={index} className="text-sm text-gray-700">{reason}</li>
                ))}
              </ul>
            </div>
          )}
          {parsedNotes.customNote && (
            <div>
              <strong>Additional Notes:</strong>
              <p className="text-sm text-gray-700 mt-1">{parsedNotes.customNote}</p>
            </div>
          )}
        </div>
      )
    } catch (error) {
      return (
        <div className="mt-2 p-3 bg-gray-50 rounded-lg">
          <p className="text-sm text-gray-700">
            <strong>Notes:</strong> {notes}
          </p>
        </div>
      )
    }
  }

  // Add status badge display function
  const getLoadedQuantitiesStatusBadge = (status?: string) => {
    if (!status || status === 'not_started') {
      return (
        <span className="px-3 py-1.5 text-sm font-medium rounded-full bg-gray-200 text-gray-700">
          Not Started
        </span>
      );
    }
    if (status === 'draft') {
      return (
        <span className="px-3 py-1.5 text-sm font-medium rounded-full bg-amber-200 text-amber-800">
          Draft
        </span>
      );
    }
    if (status === 'completed') {
      return (
        <span className="px-3 py-1.5 text-sm font-medium rounded-full bg-green-200 text-green-800">
          Completed
        </span>
      );
    }
    return null;
  };

  // Helper function to get product status dot color
  const getProductStatusDot = (item: OrderItem): string => {
    if (!item.loaded_quantity) return 'bg-red-500'; // not started
    if (item.bag_count === null || item.bag_count === undefined) return 'bg-amber-500'; // partial
    return 'bg-green-500'; // completed
  };

  // New Customer Filter Change Handler
  const handleCustomerFilterChange = (value: string) => {
    setCustomerFilter(value)
    setPlaceOfSupplyFilter('all')
  }

  if (loading && orders.length === 0) return (
    <div className="flex items-center justify-center h-64">
      <div className="text-gray-500">Loading orders...</div>
    </div>
  )

  return (
    <div className="p-6">
      {/* Offline cache message */}
      {!isOnline && noOfflineCacheAvailable && (
        <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-lg">
          <p className="text-amber-800 text-sm font-medium">
            No cached data available. Please connect to the internet to load orders.
          </p>
        </div>
      )}

      {/* Header - Non-sticky for mobile, sticky for desktop */}
      <div className="hidden md:block sticky top-0 z-20 bg-white pt-6 pb-6 mb-6 border-b shadow-sm -mx-6 px-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Sales Orders</h1>
            <p className="text-sm text-gray-600">Manage all orders and returns</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleManualRefresh}
              disabled={isRefreshing || loading}
              className="flex items-center px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300"
              title="Refresh orders"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="ml-2 text-sm font-medium">Refresh</span>
            </button>
            <button
              onClick={handleExportToExcel}
              disabled={filteredOrders.length === 0}
              className="flex items-center px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4 mr-2" />
              Export to Excel
            </button>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-4 mb-4">
<div className={`grid grid-cols-1 gap-3 mb-4 ${(user?.role === 'Admin' || user?.role === 'Super Admin') ? 'md:grid-cols-[160px_1fr_160px_160px_160px_200px]' : 'md:grid-cols-[160px_1fr_160px_160px_200px]'}`}>
            {/* Keep all your filter inputs exactly as they are */}
            <div className="relative">
              <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              >
                <option value="all">All Statuses</option>
                {['Pending', 'Assigned', 'Products Loaded', 'Product Reloaded', 'Security Check Incomplete', 'Security Checked', 'Security Check Bypassed Due to Off Hours', 'Departed Farm', 'Delivered', 'Cancelled', 'Completed', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected', 'Transferred'].map(status => (
                  <option key={status} value={status}>{status === 'Delivered' ? 'Delivered - Full Payment Collected' : status === 'Delivered - Payment Partially Collected' ? 'Delivered - Partial Payment Collected' : status === 'Delivered - Payment Not Collected' ? 'Delivered - No Payment Collected' : status === 'Transferred' ? 'Transferred Out' : status}</option>
                ))}
              </select>
            </div>

            {/* First customer filter in desktop view - Replaced with SearchableCustomerDropdown */}
            <SearchableCustomerDropdown 
              customers={customersList} 
              value={customerFilter} 
              onChange={handleCustomerFilterChange} 
            />

            {/* New Place of Supply Dropdown for Admin and Super Admin */}
            {(user?.role === 'Admin' || user?.role === 'Super Admin') && (
              <div className="relative">
                <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <select
                  value={placeOfSupplyFilter}
                  onChange={(e) => setPlaceOfSupplyFilter(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                >
                  <option value="all">All Places of Supply</option>
                  {(customerFilter !== 'all'
                    ? customersList.filter(c => c.id === customerFilter && c.place_of_supply).map(c => c.place_of_supply as string)
                    : placeOfSupplyList
                  ).map(pos => (
                    <option key={pos} value={pos}>{pos}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative">
              <Truck className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <select
                value={salesRepFilter}
                onChange={(e) => setSalesRepFilter(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              >
                <option value="all">All Sales Reps</option>
                {salesRepsList.map(rep => (
                  <option key={rep.id} value={rep.id}>{rep.username}</option>
                ))}
              </select>
            </div>

            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                type="date"
                value={deliveryDateFilter}
                onChange={(e) => setDeliveryDateFilter(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                placeholder="Delivery Date"
              />
            </div>

            <div className="relative md:col-span-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                type="text"
                placeholder="Search all fields..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent shadow-sm"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Header - Non-sticky */}
      <div className="block md:hidden">
        <div className="mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Sales Orders</h1>
            <p className="text-sm text-gray-600">Manage all orders and returns</p>
          </div>
          <div className="flex items-center gap-2 mt-4">
            <button
              onClick={handleManualRefresh}
              disabled={isRefreshing || loading}
              className="flex items-center px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300"
              title="Refresh orders"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="ml-2 text-sm font-medium">Refresh</span>
            </button>
            <button
              onClick={handleExportToExcel}
              disabled={filteredOrders.length === 0}
              className="flex items-center px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4 mr-2" />
              Export to Excel
            </button>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-4 mb-4">
          <div className="grid grid-cols-1 gap-4 mb-4">
            {/* Mobile filter inputs */}
            <div className="relative">
              <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              >
                <option value="all">All Statuses</option>
                {['Pending', 'Assigned', 'Products Loaded', 'Product Reloaded', 'Security Check Incomplete', 'Security Checked', 'Security Check Bypassed Due to Off Hours', 'Departed Farm', 'Delivered', 'Cancelled', 'Completed', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected', 'Transferred'].map(status => (
                  <option key={status} value={status}>{status === 'Delivered' ? 'Delivered - Full Payment Collected' : status === 'Delivered - Payment Partially Collected' ? 'Delivered - Partial Payment Collected' : status === 'Delivered - Payment Not Collected' ? 'Delivered - No Payment Collected' : status === 'Transferred' ? 'Transferred Out' : status}</option>
                ))}
              </select>
            </div>

            {/* Second customer filter in mobile/tablet view - Replaced with SearchableCustomerDropdown */}
            <SearchableCustomerDropdown 
              customers={customersList} 
              value={customerFilter} 
              onChange={handleCustomerFilterChange} 
            />

            {/* New Place of Supply Dropdown for Admin and Super Admin in Mobile */}
            {(user?.role === 'Admin' || user?.role === 'Super Admin') && (
              <div className="relative">
                <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <select
                  value={placeOfSupplyFilter}
                  onChange={(e) => setPlaceOfSupplyFilter(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                >
                  <option value="all">All Places of Supply</option>
                  {(customerFilter !== 'all'
                    ? customersList.filter(c => c.id === customerFilter && c.place_of_supply).map(c => c.place_of_supply as string)
                    : placeOfSupplyList
                  ).map(pos => (
                    <option key={pos} value={pos}>{pos}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative">
              <Truck className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <select
                value={salesRepFilter}
                onChange={(e) => setSalesRepFilter(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              >
                <option value="all">All Sales Reps</option>
                {salesRepsList.map(rep => (
                  <option key={rep.id} value={rep.id}>{rep.username}</option>
                ))}
              </select>
            </div>

            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                type="date"
                value={deliveryDateFilter}
                onChange={(e) => setDeliveryDateFilter(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                placeholder="Delivery Date"
              />
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                type="text"
                placeholder="Search all fields..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent shadow-sm"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="block md:hidden">
          <div className="space-y-3">
            {getCurrentPageOrders().map((order) => {
              // Determine card styling based on transfer status with sender/receiver check
              let cardClassName = 'bg-white border border-gray-200 rounded-xl p-4 shadow-sm';
              let transferBadge = null;
              
              if (order.transfer_status === 'pending_acceptance') {
                cardClassName = 'bg-amber-50 border border-amber-400 rounded-xl p-4 shadow-sm';
                transferBadge = (
                  <div className="mt-2 p-2 bg-amber-100 border border-amber-300 rounded-md text-sm text-amber-800">
                    Transfer pending — awaiting {order.transferred_to_username}'s acceptance
                  </div>
                );
              } else if (order.transfer_status === 'transferred_out') {
                // Check if current user is the sender
                if (order.transferred_from_user_id === user?.id) {
                  // Sender view
                  cardClassName = 'bg-gray-50 border border-gray-300 rounded-xl p-4 shadow-sm opacity-70';
                  transferBadge = (
                    <div className="mt-2 p-2 bg-gray-200 rounded-md text-sm text-gray-700">
                      Transferred out to {order.transferred_to_username}
                    </div>
                  );
                } else {
                  // Receiver view
                  cardClassName = 'bg-teal-50 border border-teal-300 rounded-xl p-4 shadow-sm';
                  transferBadge = (
                    <div className="mt-2 p-2 bg-teal-100 rounded-md text-sm text-teal-800">
                      Transferred got from {order.transferred_from_username || 'another sales rep'}
                    </div>
                  );
                }
              }
              
              return (
              <div key={order.id} className={user?.role === 'Order Manager' ? 'bg-white border border-amber-200 rounded-xl p-4 shadow-md' : cardClassName}>
                {/* Order Manager Enhanced Card */}
                {user?.role === 'Order Manager' ? (
                  <>
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-3">
                          <div className="w-10 h-10 bg-amber-100 rounded-full flex items-center justify-center">
                            <FileText className="w-5 h-5 text-amber-600" />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-gray-900">
                              Order {order.order_display_id}
                            </h3>
                            {/* Prominent loading status row */}
                            <div className="mt-2">
                              {getLoadedQuantitiesStatusBadge(order.loaded_quantities_status)}
                            </div>
                          </div>
                        </div>

                        {/* Customer and vehicle info with larger text */}
                        <div className="space-y-3 text-base">
                          <div className="flex items-start">
                            <span className="text-gray-600 font-medium w-28">Customer:</span>
                            <span className="text-gray-900 flex-1 break-words">{order.customers.name}</span>
                          </div>
                          {order.customers.vat_status === 'VAT' && order.customers.place_of_supply && (
                            <div className="flex items-start">
                              <span className="text-gray-600 font-medium w-28">Place of Supply:</span>
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                                {order.customers.place_of_supply}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center">
                            <Truck className="w-4 h-4 text-gray-500 mr-2" />
                            <span className="text-gray-900 font-medium">{order.vehicle_number || 'No vehicle assigned'}</span>
                          </div>
                          <div className="flex items-center">
                            <Calendar className="w-4 h-4 text-gray-500 mr-2" />
                            <span className="text-gray-900">
                              {order.delivery_date ? new Date(order.delivery_date).toLocaleDateString('en-US', { 
                                weekday: 'short', 
                                month: 'short', 
                                day: 'numeric', 
                                year: 'numeric' 
                              }) : 'No delivery date'}
                            </span>
                          </div>
                        </div>

                        {/* FIX 8: Product summary pills - filter out not_available items */}
                        {order.order_items && order.order_items.filter(i => !i.not_available).length > 0 && (
                          <div className="mt-4">
                            <p className="text-sm font-semibold text-gray-700 mb-2">Products:</p>
                            <div className="flex flex-wrap gap-2">
                              {order.order_items.filter(i => !i.not_available).map((item, idx) => {
                                const status = getProductLoadingStatus(item);
                                const dotColor = getProductStatusDot(item);
                                return (
                                  <div 
                                    key={idx} 
                                    className="inline-flex items-center bg-gray-100 rounded-full px-3 py-1.5 text-sm border border-gray-200"
                                    title={`${item.products.name}: ${status === 'not_started' ? 'Not started' : status === 'partial' ? 'Quantity set, bags pending' : 'Completed'}`}
                                  >
                                    <span className={`w-2.5 h-2.5 rounded-full mr-2 ${dotColor}`}></span>
                                    <span className="max-w-[120px] truncate">{item.products.name}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Full-width action bar at bottom - only show if status is Assigned */}
                    {order.status === 'Assigned' && (
                      <div className="mt-5 pt-4 border-t border-gray-200">
                        <button
                          onClick={() => setSelectedOrderForLoadedQuantity(order)}
                          className="w-full flex items-center justify-center px-6 py-4 bg-amber-600 text-white text-base font-medium rounded-lg hover:bg-amber-700 transition-colors touch-manipulation"
                        >
                          <Package className="w-5 h-5 mr-3" />
                          Set Loaded Quantities
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  /* Regular card for non-Order Manager roles */
                  <>
                    <div className="mb-3 pb-3 border-b border-gray-100">
                      {/* Row 1: Icon + Order ID + Action Buttons */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center min-w-0">
                          <div className="w-9 h-9 bg-blue-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0">
                            <FileText className="w-4 h-4 text-blue-600" />
                          </div>
                          <h3 className="text-sm font-bold text-gray-900 truncate">
                            Order {order.order_display_id}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2 ml-3 flex-shrink-0">
                          {hasChickenProducts(order) && user?.role === 'Sales Rep' && (
                            <button
                              onClick={() => handleOpenWeightModal(order)}
                              className={`p-2.5 rounded-full touch-manipulation relative ${
                                order.final_delivery_weight_locked
                                  ? 'text-red-600 bg-red-100 hover:bg-red-200'
                                  : 'text-amber-600 bg-amber-100 hover:bg-amber-200'
                              }`}
                              title={order.final_delivery_weight_locked ? 'View Final Delivery Weights (Locked)' : 'Manage Final Delivery Weights'}
                            >
                              <Scale className="w-5 h-5" />
                              {order.final_delivery_weight_locked && (
                                <span className="absolute -top-1 -right-1 w-4 h-4 flex items-center justify-center">
                                  <Lock className="w-3 h-3 text-red-600" />
                                </span>
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => openOrderModal(order)}
                            className="p-2.5 text-blue-600 bg-blue-100 rounded-full hover:bg-blue-200 touch-manipulation"
                            title="View Details"
                          >
                            <Eye className="w-5 h-5" />
                          </button>
                          {/* CHANGE 2: Green indicator for loaded quantities */}
                          {user?.role === 'Order Manager' && order.status === 'Assigned' && order.order_items?.some(item => item.loaded_quantity) && (
                            <span className="inline-flex items-center px-2 py-1 bg-green-100 text-green-700 text-xs font-medium rounded-full">
                              Loaded Quantity Set
                            </span>
                          )}
                        </div>
                      </div>
                      {/* Row 2: Status badge on its own line */}
                      <div className="mt-2 ml-12">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium ${
                          order.status === 'Delivered' || order.status === 'Completed'
                            ? 'bg-green-100 text-green-800'
                            : order.status === 'Security Check Incomplete'
                            ? 'bg-red-100 text-red-800'
                            : order.status === 'Cancelled'
                            ? 'bg-red-100 text-red-800'
                            : order.status === 'Security Checked'
                            ? 'bg-blue-100 text-blue-800'
                            : order.status === 'Security Check Bypassed Due to Off Hours'
                            ? 'bg-yellow-100 text-yellow-800'
                            : order.status === 'Delivered - Payment Not Collected'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-yellow-100 text-yellow-800'
                        }`}>
                          {order.status === 'Delivered' ? 'Delivered - Full Payment Collected' : 
                           order.status === 'Delivered - Payment Partially Collected' ? 'Delivered - Partial Payment Collected' :
                           order.status === 'Delivered - Payment Not Collected' ? 'Delivered - No Payment Collected' :
                           order.status}
                        </span>
                        {transferBadge}
                      </div>
                    </div>
                    
                    <div className="space-y-2.5">
                      <div className="flex items-start">
                        <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Customer:</span>
                        <span className="text-gray-900 text-sm flex-1 break-words">{order.customers.name}</span>
                      </div>
                      {order.customers.vat_status === 'VAT' && order.customers.place_of_supply && (
                        <div className="flex items-start">
                          <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Supply:</span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                            {order.customers.place_of_supply}
                          </span>
                        </div>
                      )}
                      <div className="flex items-start">
                        <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Sales Rep:</span>
                        <span className="text-gray-900 text-sm flex-1 break-words">{order.assigned_user?.username || 'Unassigned'}</span>
                      </div>
                      <div className="flex items-start">
                        <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Vehicle:</span>
                        <span className="text-gray-900 text-sm flex-1">{order.vehicle_number || 'N/A'}</span>
                      </div>
                      {user?.role !== 'Security Guard' && user?.role !== 'Order Manager' && (
                        <>
                          <div className="flex items-start">
                            <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Total:</span>
                            <span className="text-gray-900 text-sm flex-1 font-bold">{formatCurrency(order.total_amount || getOrderTotal(order))}</span>
                          </div>
                          {(user?.role === 'Finance Admin' || user?.role === 'Admin' || user?.role === 'Super Admin') && (
                            <>
                              <div className="flex items-start">
                                <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Collected:</span>
                                <span className="text-gray-900 text-sm flex-1 font-semibold">{formatCurrency(order.collected_amount || 0)}</span>
                              </div>
                              <div className="flex items-start">
                                <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Pending:</span>
                                <span className="text-gray-900 text-sm flex-1 font-semibold">{formatCurrency(getPendingBalance(order))}</span>
                              </div>
                              <div className="flex items-start">
                                <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Payment:</span>
                                <div className="flex-1">
                                  {renderPaymentStatus(order)}
                                </div>
                              </div>
                            </>
                          )}
                        </>
                      )}
                      
                      <div className="flex items-start">
                        <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Delivery:</span>
                        <span className="text-gray-900 text-sm flex-1">{order.delivery_date ? new Date(order.delivery_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A'}</span>
                      </div>
                      {order.completed_at && (
                        <div className="flex items-start">
                          <span className="text-gray-400 text-xs font-medium w-20 flex-shrink-0">Completed:</span>
                          <span className="text-gray-900 text-sm flex-1">{new Date(order.completed_at).toLocaleString()}</span>
                        </div>
                      )}
                      {user?.role !== 'Order Manager' && (
                        <div className="pt-3 border-t border-gray-200 mt-3">
                          <span className="block text-gray-400 text-xs font-medium mb-1.5">Update Status</span>
                          {/* CHANGE 3 — Add a "waiting" notice for Sales Rep in the mobile card view when status is "Assigned" */}
                          {user?.role === 'Sales Rep' && order.status === 'Assigned' ? (
                            <div className="w-full text-sm border border-amber-300 rounded-lg px-3 py-2.5 bg-amber-50 text-amber-800 flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                              </svg>
                              Awaiting product loading by Order Manager
                            </div>
                          ) : (
                            <select
                              value={order.status}
                              onChange={(e) => handleUpdateOrderStatus(order.id, e.target.value as Order['status'])}
                              disabled={processing}
                              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 bg-white disabled:bg-gray-100 disabled:cursor-not-allowed"
                            >
                              {getAvailableStatusOptions(order).map(option => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                      {/* Location 1: Mobile View Bypass Button - isOffHoursSriLanka removed */}
                      {user?.role === 'Security Guard' && order.status === 'Security Check Incomplete' && (
                        <div className="pt-3 mt-3 border-t border-gray-200">
                          <button
                            onClick={() => handleBypassSecurityCheck(order.id)}
                            disabled={processing}
                            className="w-full flex items-center justify-center px-4 py-2.5 bg-yellow-500 text-white text-xs font-medium rounded-md hover:bg-yellow-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            <ShieldOff className="w-4 h-4 mr-2" />
                            Bypass Security Check
                          </button>
                        </div>
                      )}
                      {/* Step 4: Add Transfer button in mobile card view */}
                      {user?.role === 'Sales Rep' && (order.status === 'Assigned' || order.status === 'Products Loaded') && order.assigned_to === user.id && !order.transfer_status?.match(/pending_acceptance|transferred_out/) && (
                        <div className="pt-3 mt-3 border-t border-gray-200">
                          <button
                            onClick={() => setTransferringOrder(order)}
                            className="w-full flex items-center justify-center px-4 py-3 bg-amber-500 text-white text-sm font-medium rounded-lg hover:bg-amber-600 active:bg-amber-700 transition-colors touch-manipulation"
                          >
                            <ArrowRightLeft className="w-4 h-4 mr-2" />
                            Transfer to Another Sales Rep
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )})}
          </div>
        </div>

        <div className="hidden md:block">
          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)]" style={{ position: 'relative' }}>
            <table className="w-full">
              <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Order ID</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Customer</th>
                  {/* ADDED: Place of Supply column header for Order Manager */}
                  {user?.role === 'Order Manager' && (
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Place of Supply</th>
                  )}
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Purchase Order ID</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Assigned Sales Rep</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Vehicle Number</th>
                  {user?.role !== 'Security Guard' && user?.role !== 'Order Manager' && (
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Total Amount</th>
                  )}
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Delivery Date</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Status</th>
                  {/* New Loading Progress column for Order Manager */}
                  {user?.role === 'Order Manager' && (
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Loading Progress</th>
                  )}
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider border-b-2 border-gray-200 bg-gray-50">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {getCurrentPageOrders().map((order, index) => {
                  const progress = user?.role === 'Order Manager' ? getOrderLoadingProgress(order) : null;
                  // Determine row styling based on transfer status with sender/receiver check
                  let rowClassName = '';
                  let transferStatusBadge = null;
                  
                  if (order.transfer_status === 'pending_acceptance') {
                    rowClassName = 'bg-amber-50';
                    transferStatusBadge = (
                      <div className="text-xs text-amber-800 mt-1">
                        Transfer pending — awaiting {order.transferred_to_username}'s acceptance
                      </div>
                    );
                  } else if (order.transfer_status === 'transferred_out') {
                    // Check if current user is the sender
                    if (order.transferred_from_user_id === user?.id) {
                      // Sender view
                      rowClassName = 'bg-gray-50 opacity-70';
                      transferStatusBadge = (
                        <div className="text-xs text-gray-600 mt-1">
                          Transferred out to {order.transferred_to_username}
                        </div>
                      );
                    } else {
                      // Receiver view
                      rowClassName = 'bg-teal-50';
                      transferStatusBadge = (
                        <div className="text-xs text-teal-800 mt-1">
                          Transferred got from {order.transferred_from_username || 'another sales rep'}
                        </div>
                      );
                    }
                  }
                  
                  return (
                    <tr key={order.id} className={`${index % 2 === 0 ? 'bg-gray-50' : 'bg-white'} hover:bg-gray-100 ${rowClassName}`}>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                          {order.order_display_id}
                        </span>
                       </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{order.customers.name}</td>
                      {/* ADDED: Place of Supply column data for Order Manager */}
                      {user?.role === 'Order Manager' && (
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                          {order.customers.vat_status === 'VAT' && order.customers.place_of_supply ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                              {order.customers.place_of_supply}
                            </span>
                          ) : (
                            <span className="text-gray-400 text-xs">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {order.purchase_order_id || '-'}
                        </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {order.assigned_user?.username || 'Unassigned'}
                        </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {order.vehicle_number || '-'}
                        </td>
                      {user?.role !== 'Security Guard' && user?.role !== 'Order Manager' && (
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                          {formatCurrency(order.total_amount || getOrderTotal(order))}
                          </td>
                      )}
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {order.delivery_date ? formatDate(order.delivery_date) : 'N/A'}
                         </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        <div className="flex flex-col space-y-1">
                          <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-semibold ${
                            order.status === 'Delivered' || order.status === 'Completed'
                              ? 'bg-green-100 text-green-800'
                              : order.status === 'Security Check Incomplete'
                              ? 'bg-red-100 text-red-800'
                              : order.status === 'Cancelled'
                              ? 'bg-red-100 text-red-800'
                              : order.status === 'Security Checked'
                              ? 'bg-blue-100 text-blue-800'
                              : order.status === 'Security Check Bypassed Due to Off Hours'
                              ? 'bg-yellow-100 text-yellow-800'
                              : order.status === 'Delivered - Payment Not Collected'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-yellow-100 text-yellow-800'
                          }`}>
                            {order.status === 'Delivered' ? 'Delivered - Full Payment Collected' : 
                             order.status === 'Delivered - Payment Partially Collected' ? 'Delivered - Partial Payment Collected' :
                             order.status === 'Delivered - Payment Not Collected' ? 'Delivered - No Payment Collected' :
                             order.status}
                          </span>
                          {/* Add badge for Order Manager */}
                          {user?.role === 'Order Manager' && getLoadedQuantitiesStatusBadge(order.loaded_quantities_status)}
                          {transferStatusBadge}
                        </div>
                        </td>
                      {/* New Loading Progress column for Order Manager */}
                      {user?.role === 'Order Manager' && progress && (
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex flex-col space-y-1">
                            <span className="text-xs text-gray-600">
                              {progress.completed}/{progress.total} products
                            </span>
                            <div className="flex items-center space-x-1">
                              <div className="w-16 h-2 bg-gray-200 rounded-full overflow-hidden">
                                <div 
                                  className={`h-full ${
                                    progress.status === 'completed' ? 'bg-green-500' :
                                    progress.status === 'partial' ? 'bg-amber-500' : 'bg-gray-300'
                                  }`}
                                  style={{ width: `${(progress.completed / progress.total) * 100}%` }}
                                ></div>
                              </div>
                              <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                                progress.status === 'completed' ? 'bg-green-100 text-green-700' :
                                progress.status === 'partial' ? 'bg-amber-100 text-amber-700' :
                                'bg-gray-100 text-gray-600'
                              }`}>
                                {progress.status === 'completed' ? 'Complete' :
                                 progress.status === 'partial' ? 'Partial' : 'Not Started'}
                              </span>
                            </div>
                          </div>
                          </td>
                      )}
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                        <div className="flex space-x-2 items-center">
                          {user?.role === 'Order Manager' ? (
                            // Order Manager: Only show Set Loaded Quantity button
                            order.status === 'Assigned' && (
                              <>
                                <button
                                  onClick={() => setSelectedOrderForLoadedQuantity(order)}
                                  className="inline-flex items-center px-4 py-2.5 bg-amber-600 text-white text-sm rounded-lg hover:bg-amber-700"
                                >
                                  <Package className="w-4 h-4 mr-2" />
                                  Set Loaded Quantity
                                </button>
                                {/* CHANGE 5: Green indicator for loaded quantities */}
                                {order.order_items?.some(item => item.loaded_quantity) && (
                                  <span className="inline-flex items-center px-2 py-1 bg-green-100 text-green-700 text-xs font-medium rounded-lg ml-2">
                                    Loaded Quantity Set
                                  </span>
                                )}
                              </>
                            )
                          ) : (
                            // Other roles: Show normal controls
                            <>
                              {hasChickenProducts(order) && user?.role === 'Sales Rep' && (
                                <button
                                  onClick={() => handleOpenWeightModal(order)}
                                  className={`p-2 rounded-full hover:bg-amber-100 relative ${
                                    order.final_delivery_weight_locked
                                      ? 'text-red-600 hover:bg-red-100'
                                      : 'text-amber-600 hover:text-amber-900'
                                  }`}
                                  title={order.final_delivery_weight_locked ? 'View Final Delivery Weights (Locked)' : 'Manage Final Delivery Weights'}
                                >
                                  <Scale className="w-4 h-4" />
                                  {order.final_delivery_weight_locked && (
                                    <span className="absolute -top-0.5 -right-0.5">
                                      <Lock className="w-2.5 h-2.5 text-red-600" />
                                    </span>
                                  )}
                                </button>
                              )}
                              <button
                                onClick={() => openOrderModal(order)}
                                className="p-2 text-blue-600 hover:text-blue-900 rounded-full hover:bg-blue-100"
                                title="View Details"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {/* Step 3: Add Transfer button in desktop table Actions cell */}
                              {user?.role === 'Sales Rep' && (order.status === 'Assigned' || order.status === 'Products Loaded') && order.assigned_to === user.id && !order.transfer_status?.match(/pending_acceptance|transferred_out/) && (
                                <button
                                  onClick={() => setTransferringOrder(order)}
                                  className="p-2 text-amber-600 hover:text-amber-900 rounded-full hover:bg-amber-100"
                                  title="Transfer to another sales rep"
                                >
                                  <ArrowRightLeft className="w-4 h-4" />
                                </button>
                              )}

                              {/* CHANGE 4 — Add the same "waiting" notice for the desktop table view */}
                              {user?.role === 'Sales Rep' && order.status === 'Assigned' ? (
                                <div className="text-xs border border-amber-300 rounded px-3 py-2 bg-amber-50 text-amber-800 flex items-center gap-1.5">
                                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                  </svg>
                                  Awaiting product loading
                                </div>
                              ) : (
                                <select
                                  value={order.status}
                                  onChange={(e) => handleUpdateOrderStatus(order.id, e.target.value as Order['status'])}
                                  disabled={processing}
                                  className="text-sm border border-gray-300 rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-red-500"
                                >
                                  {getAvailableStatusOptions(order).map(option => (
                                    <option key={option.value} value={option.value}>
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              )}

                              {/* Location 2: Desktop View Bypass Button - isOffHoursSriLanka removed */}
                              {user?.role === 'Security Guard' && order.status === 'Security Check Incomplete' && (
                                <button
                                  onClick={() => handleBypassSecurityCheck(order.id)}
                                  disabled={processing}
                                  className="flex items-center px-3 py-2 bg-yellow-500 text-white rounded hover:bg-yellow-600 disabled:opacity-50 text-sm"
                                  title="Bypass Security Check"
                                >
                                  <ShieldOff className="w-4 h-4 mr-1" />
                                  Bypass
                                </button>
                              )}
                            </>
                          )}
                        </div>
                       </td>
                     </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Pagination Controls */}
      <div className="mt-6 bg-white rounded-xl shadow-sm border border-gray-100 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* LEFT SIDE: Showing X to Y of Z orders text */}
        <div className="text-sm text-gray-600">
          Showing <span className="font-semibold text-gray-900">{currentPage === 1 ? 1 : (currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-semibold text-gray-900">{Math.min(currentPage * itemsPerPage, filteredOrders.length)}</span> of <span className="font-semibold text-gray-900">{filteredOrders.length}</span> orders
        </div>
        
        {/* CENTER: Pagination buttons with ellipsis */}
        <div className="flex items-center space-x-2">
          <button
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage === 1}
            className="p-2 text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            title="Previous Page"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          
          <div className="flex items-center space-x-1">
            {getPageNumbers().map((page, index) => {
              if (page === 'ellipsis') {
                return (
                  <span key={`ellipsis-${index}`} className="px-3 py-1 text-gray-400">
                    ...
                  </span>
                );
              }
              return (
                <button
                  key={page}
                  onClick={() => handlePageChange(page)}
                  className={`px-3 py-1 rounded-lg transition-colors ${
                    currentPage === page
                      ? 'bg-red-500 text-white font-semibold'
                      : 'text-gray-700 border border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  {page}
                </button>
              );
            })}
          </div>
          
          <button
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage === totalPages}
            className="p-2 text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            title="Next Page"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        {/* RIGHT SIDE: Go to page input */}
        <div className="flex items-center space-x-2">
          <span className="text-sm text-gray-600 whitespace-nowrap">Go to page:</span>
          <div className="flex items-center space-x-1">
            <input
              type="number"
              min="1"
              max={totalPages}
              value={goToPage}
              onChange={(e) => setGoToPage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleGoToPage()}
              className="w-16 px-2 py-1 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-red-500 focus:border-transparent"
              placeholder="Page"
            />
            <button
              onClick={handleGoToPage}
              className="px-3 py-1 bg-gray-100 text-gray-700 text-sm rounded-lg hover:bg-gray-200 transition-colors border border-gray-300"
            >
              Go
            </button>
          </div>
        </div>
      </div>

      {showOrderModal && selectedOrder && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-gray-900">Order Details {selectedOrder.order_display_id}</h2>
              <button onClick={() => setShowOrderModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
            </div>

            {/* Customer Information Section */}
            <div className="mb-6 p-4 bg-gray-50 rounded-lg border border-gray-200">
              <h3 className="text-lg font-semibold text-gray-800 mb-3">Customer Information</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div className="flex items-center">
                  <span className="font-medium text-gray-600 w-24 flex-shrink-0">Name:</span>
                  <span className="text-gray-800">{selectedOrder.customers.name}</span>
                </div>
                <div className="flex items-center">
                  <span className="font-medium text-gray-600 w-24 flex-shrink-0">Address:</span>
                  <span className="text-gray-800">{selectedOrder.customers.address}</span>
                </div>
                <div className="flex items-center">
                  <span className="font-medium text-gray-600 w-24 flex-shrink-0">Phone:</span>
                  <span className="text-gray-800">{selectedOrder.customers.phone_number}</span>
                </div>
                {selectedOrder.customers.email && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">Email:</span>
                    <span className="text-gray-800">{selectedOrder.customers.email}</span>
                  </div>
                )}
                {user?.role !== 'Security Guard' && (
                  <>
                    <div className="flex items-center">
                      <span className="font-medium text-gray-600 w-24 flex-shrink-0">VAT Status:</span>
                      <span className="text-gray-800">{selectedOrder.customers.vat_status || 'Not specified'}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="font-medium text-gray-600 w-24 flex-shrink-0">Payment Category:</span>
                      <span className="text-gray-800">{selectedOrder.customers.payment_category || 'Not specified'}</span>
                    </div>
                    {selectedOrder.customers.vat_status === 'VAT' && selectedOrder.customers.place_of_supply && (
                      <div className="flex items-center col-span-2">
                        <span className="font-medium text-gray-600 w-24 flex-shrink-0">Place of Supply:</span>
                        <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                          {selectedOrder.customers.place_of_supply}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Order General Details Section */}
            <div className="mb-6 p-4 bg-gray-50 rounded-lg border border-gray-200">
              <h3 className="text-lg font-semibold text-gray-800 mb-3">Order General Details</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {selectedOrder.purchase_order_id && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">PO ID:</span>
                    <span className="text-gray-800">{selectedOrder.purchase_order_id}</span>
                  </div>
                )}
                {selectedOrder.vehicle_number && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">Vehicle:</span>
                    <span className="text-gray-800">{selectedOrder.vehicle_number}</span>
                  </div>
                )}
                {selectedOrder.delivery_date && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">Delivery Date:</span>
                    <span className="text-gray-800">{formatDate(selectedOrder.delivery_date)}</span>
                  </div>
                )}
                {selectedOrder.created_at && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">Created At:</span>
                    <span className="text-gray-800">{new Date(selectedOrder.created_at).toLocaleString()}</span>
                  </div>
                )}
                {selectedOrder.completed_at && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">Completed At:</span>
                    <span className="text-gray-800">{new Date(selectedOrder.completed_at).toLocaleString()}</span>
                  </div>
                )}
                {selectedOrder.assigned_user && (
                  <div className="flex items-center">
                    <span className="font-medium text-gray-600 w-24 flex-shrink-0">Sales Rep:</span>
                    <span className="text-gray-800">{selectedOrder.assigned_user.username}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Payment & VAT Information Section - Hidden for Security Guard */}
            {user?.role !== 'Security Guard' && (
              <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
                  <h3 className="text-lg font-semibold text-blue-800 mb-3">VAT Information</h3>
                  <div className="grid grid-cols-1 gap-y-2 text-sm">
                    <div className="flex items-center">
                      <span className="font-medium text-blue-700 w-32 flex-shrink-0">VAT Applicable:</span>
                      <span className="text-blue-900">{selectedOrder.is_vat_applicable ? 'Yes' : 'No'}</span>
                    </div>
                    {selectedOrder.is_vat_applicable && (
                      <>
                        <div className="flex items-center">
                          <span className="font-medium text-blue-700 w-32 flex-shrink-0">VAT Amount:</span>
                          <span className="text-blue-900">{formatCurrency(selectedOrder.vat_amount || 0)}</span>
                        </div>
                        <div className="flex items-center">
                          <span className="font-medium text-blue-700 w-32 flex-shrink-0">Subtotal:</span>
                          <span className="text-blue-900">{formatCurrency((selectedOrder.total_amount || getOrderTotal(selectedOrder)) - (selectedOrder.vat_amount || 0))}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="p-4 bg-green-50 rounded-lg border border-green-200">
                  <h3 className="text-lg font-semibold text-green-800 mb-3">Payment Information</h3>
                  <div className="grid grid-cols-1 gap-y-2 text-sm">
                    <div className="flex items-center">
                      <span className="font-medium text-green-700 w-32 flex-shrink-0">Total Amount:</span>
                      <span className="text-green-900">{formatCurrency(selectedOrder.total_amount || getOrderTotal(selectedOrder))}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="font-medium text-green-700 w-32 flex-shrink-0">Collected Amount:</span>
                      <span className="text-green-900">{formatCurrency(selectedOrder.collected_amount || 0)}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="font-medium text-green-700 w-32 flex-shrink-0">Pending Balance:</span>
                      <span className="text-green-900">{formatCurrency(getPendingBalance(selectedOrder))}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="font-medium text-green-700 w-32 flex-shrink-0">Payment Method:</span>
                      <span className="text-green-900">{selectedOrder.payment_method || 'N/A'}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="font-medium text-green-700 w-32 flex-shrink-0">Receipt No:</span>
                      <span className="text-green-900">{selectedOrder.receipt_no || 'N/A'}</span>
                    </div>
                    <div className="flex items-center">
                      <span className="font-medium text-green-700 w-32 flex-shrink-0">Payment Status:</span>
                      <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${
                        selectedOrder.payment_status === 'fully_paid' ? 'bg-green-100 text-green-800' :
                        selectedOrder.payment_status === 'partially_paid' ? 'bg-blue-100 text-blue-800' :
                        'bg-red-100 text-red-800'
                      }`}>
                        {selectedOrder.payment_status === 'fully_paid' ? 'Fully Paid' :
                         selectedOrder.payment_status === 'partially_paid' ? 'Partially Paid' : 'Unpaid'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Weight Verification Section */}
            <div className="mb-6 p-4 bg-blue-50 rounded-lg border border-blue-200">
              <h3 className="text-lg font-semibold text-blue-800 mb-3">Weight Verification</h3>
              <div className="flex items-center space-x-2 mb-2">
                <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${
                  selectedOrder.security_check_status === 'completed'
                    ? 'bg-green-100 text-green-800'
                    : selectedOrder.security_check_status === 'incomplete'
                    ? 'bg-red-100 text-red-800'
                    : selectedOrder.security_check_status === 'bypassed'
                    ? 'bg-orange-100 text-orange-800'
                    : 'bg-gray-100 text-gray-800'
                }`}>
                  {selectedOrder.security_check_status === 'completed' ? 'Checked Complete' :
                   selectedOrder.security_check_status === 'incomplete' ? 'Checked Incomplete' :
                   selectedOrder.security_check_status === 'bypassed' ? 'Bypassed' :
                   'Pending Check'}
                </span>
              </div>
              {renderSecurityCheckNotes(selectedOrder.security_check_notes)}

              {/* Aggregated Security Check Quantities */}
              {selectedOrder.security_check_status && selectedOrder.security_check_status !== 'pending' && (
                <div className="mt-4 p-3 bg-gray-100 rounded-lg border border-gray-200">
                  <h4 className="text-md font-semibold text-gray-800 mb-2">Load Quantities</h4>
                  {(() => {
                    const { suggestedTotalQuantity, actualTotalQuantity, suggestedUnitType, actualUnitType } = getAggregatedSecurityQuantities(selectedOrder);
                    return (
                      <>
                        <p className="text-sm text-green-700 mb-1">
                          <span className="font-medium">Suggested Load Weight:</span> <span className="font-bold">{suggestedTotalQuantity.toFixed(2)} {suggestedUnitType}</span>
                        </p>
                        <p className="text-sm text-blue-700">
                          <span className="font-medium">Actual Load Weight:</span>{' '}
                          {actualTotalQuantity > 0 
                            ? `${actualTotalQuantity.toFixed(2)} ${actualUnitType}` 
                            : 'N/A'}
                        </p>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Set Loaded Quantities Button - Only for Order Manager */}
            {user?.role === 'Order Manager' && selectedOrder.status === 'Assigned' && (
              <>
                {/* Add draft indicator text */}
                {selectedOrder.loaded_quantities_status === 'draft' && (
                  <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="text-sm text-amber-800">
                      This order has draft loaded quantities. Click "Set Loaded Quantity" to complete remaining products.
                    </p>
                  </div>
                )}
                {/* Existing Set Loaded Quantity button */}
                <div className="mb-6">
                  <button
                    onClick={() => setSelectedOrderForLoadedQuantity(selectedOrder)}
                    className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 flex items-center"
                  >
                    <Package className="w-4 h-4 mr-2" />
                    Set Loaded Quantity
                  </button>
                  {/* CHANGE 9: Green indicator for loaded quantities */}
                  {selectedOrder.order_items?.some(item => item.loaded_quantity) && (
                    <span className="inline-flex items-center px-2 py-1 bg-green-100 text-green-700 text-sm font-medium rounded-lg ml-2">
                      Loaded Quantity Set
                    </span>
                  )}
                </div>
              </>
            )}

            {/* FIX 9: Order Items Section - Admin/Super Admin see all items with history note, others see only available items */}
            <div className="mb-6 p-4 bg-gray-50 rounded-lg border border-gray-200">
              <h3 className="text-lg font-semibold text-gray-800 mb-3">Order Items</h3>
              {/* Admin/Super Admin history note */}
              {(user?.role === 'Admin' || user?.role === 'Super Admin') &&
                selectedOrder.order_items.some(i => i.not_available) && (
                <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <p className="text-xs font-semibold text-amber-800 mb-1">Product Change History</p>
                  <p className="text-xs text-amber-700">
                    Originally assigned: {selectedOrder.order_items.length} product(s). &nbsp;
                    Loaded: {selectedOrder.order_items.filter(i => !i.not_available).length} product(s). &nbsp;
                    Removed as Not Available: {selectedOrder.order_items.filter(i => i.not_available).map(i => i.products?.name).join(', ')}.
                  </p>
                </div>
              )}
              <div className="space-y-3">
                {((user?.role === 'Admin' || user?.role === 'Super Admin')
                  ? selectedOrder.order_items
                  : selectedOrder.order_items.filter(i => !i.not_available)
                ).map((item, index) => {
                  // Convert quantities for display
                  const displayOriginalQuantity = convertFromKg(item.quantity, item.products?.unit_type || 'Kg', item.products?.weight_per_pack_kg);
                  const displayLoadedQuantity = item.loaded_quantity !== null && item.loaded_quantity !== undefined 
                    ? convertFromKg(item.loaded_quantity, item.products?.unit_type || 'Kg', item.products?.weight_per_pack_kg)
                    : null;
                  const displaySecurityCheckedQuantity = item.actual_quantity_after_security_check !== null && item.actual_quantity_after_security_check !== undefined
                    ? convertFromKg(item.actual_quantity_after_security_check, item.products?.unit_type || 'Kg', item.products?.weight_per_pack_kg)
                    : null;
                  
                  // Change 4 — Show "Not Available" badge in Admin order detail
                  return (
                  <div key={item.id} className={`border-b border-gray-200 pb-3 last:border-b-0 ${item.not_available ? 'opacity-60' : ''}`}>
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className={`font-medium ${item.not_available ? 'line-through text-gray-400' : 'text-gray-900'}`}>{item.products?.name || 'Product'}</p>
                          {item.not_available && (
                            (user?.role === 'Admin' || user?.role === 'Super Admin') && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200">
                                Not Available — Removed by Order Manager
                              </span>
                            )
                          )}
                        </div>
                        <p className="text-xs text-gray-500 mt-1">
                          Product ID: {item.products?.product_id || item.products?.sku || 'N/A'}
                        </p>
                        {/* Quantity Breakdown */}
                        <div className="mt-2 space-y-1">
                          <p className="text-sm text-gray-600">
                            Original: <span className="font-medium">{displayOriginalQuantity} {item.products?.unit_type || 'Kg'}</span>
                          </p>
                          {displayLoadedQuantity !== null && (
                            <p className="text-sm text-green-700">
                              Loaded: <span className="font-medium bg-green-100 px-2 py-0.5 rounded">{displayLoadedQuantity} {item.products?.unit_type || 'Kg'}</span>
                            </p>
                          )}
                          {/* CHANGE 7: Add bag count display */}
                          {item.bag_count && (
                            <div className="text-sm text-gray-600 mt-1">
                              <span className="font-medium">Bags:</span> {item.bag_count}
                              {item.bag_count_updated_at && (
                                <span className="text-xs text-gray-500 ml-2">
                                  (Updated: {new Date(item.bag_count_updated_at).toLocaleString()})
                                </span>
                              )}
                            </div>
                          )}
                          {displaySecurityCheckedQuantity !== null && (
                            <p className="text-sm text-blue-700">
                              Security Checked: <span className="font-medium">{displaySecurityCheckedQuantity} {item.products?.unit_type || 'Kg'}</span>
                            </p>
                          )}
                          {item.final_delivery_weight_kg && (
                            <p className="text-sm text-green-700">
                              Final Delivered: <span className="font-medium">{item.final_delivery_weight_kg} Kg</span>
                            </p>
                          )}
                          {item.bag_weight && (
                            <p className="text-sm text-gray-600">
                              Bag Weight: <span className="font-medium">{item.bag_weight} Kg</span>
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        {/* FIX 10: Item price display for not_available items in admin detail - show Rs 0 */}
                        <p className={`font-medium ${item.not_available ? 'text-gray-400 line-through' : 'text-gray-900'}`}>
                          {item.not_available ? formatCurrency(0) : formatCurrency(getBillingQuantity(item.final_delivery_weight_kg || item.loaded_quantity || item.quantity, item) * item.price)}
                        </p>
                        <p className="text-sm text-gray-600">{formatCurrency(item.price)}/unit</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      {/* FIX 4: Use getBillingQuantity helper for item total display */}
                      {user?.role !== 'Security Guard' && (
                        <span className="font-semibold text-gray-900">
                          {formatCurrency(item.price * getBillingQuantity(item.final_delivery_weight_kg || item.loaded_quantity || item.quantity, item))}
                        </span>
                      )}
                      {user?.role === 'Sales Rep' && (
                        <button
                          onClick={() => handleOpenReturnModal(item)}
                          className="px-3 py-1 bg-orange-500 text-white rounded-md hover:bg-orange-600 text-sm transition-colors"
                        >
                          Return
                        </button>
                      )}
                    </div>
                  </div>
                )})}
              </div>
            </div>

            {/* Tax Invoice Button - Admin/Super Admin only, VAT orders only, and only for delivered statuses */}
            {(user?.role === 'Admin' || user?.role === 'Super Admin') && 
             selectedOrder.is_vat_applicable && 
             DELIVERED_STATUSES_FOR_TAX_INVOICE.includes(selectedOrder.status) && (
              <div className="mt-4 pt-4 border-t border-gray-200">
                <button
                  onClick={handleOpenTaxInvoiceModal}
                  disabled={taxInvoiceLoading}
                  className="w-full flex items-center justify-center px-4 py-3 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FileText className="w-5 h-5 mr-2" />
                  {taxInvoiceLoading ? 'Loading Invoice...' : 'View Tax Invoice'}
                </button>
              </div>
            )}

            {/* CHANGED: Modified the condition to include both 'partially_paid' and 'unpaid' statuses */}
            {user?.role === 'Sales Rep' && selectedOrder.payment_status === 'partially_paid' && getPendingBalance(selectedOrder) > 0 && (
              <div className="mt-6 pt-4 border-t border-gray-200">
                <button
                  onClick={() => {
                    setCurrentOrderForPayment(selectedOrder);
                    setIsSubsequentPayment(true);
                    setAllowPartialPayment(true);
                    setPaymentCollectedAmount('');
                    setPaymentMethod(null);
                    setPaymentError(null);
                    setInitialPaymentStatus('partial');
                    setShowPaymentConfirmationModal(true);
                    setShowOrderModal(false);
                  }}
                  className="w-full flex items-center justify-center px-4 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors"
                >
                  <DollarSign className="w-5 h-5 mr-2" />
                  Collect Remaining Payment ({formatCurrency(getPendingBalance(selectedOrder))})
                </button>
              </div>
            )}

            {/* Location 3: Order Details Modal Bypass Button - isOffHoursSriLanka removed */}
            {user?.role === 'Security Guard' && selectedOrder.status === 'Security Check Incomplete' && (
              <div className="mt-4 pt-4 border-t border-gray-200">
                <button
                  onClick={() => handleBypassSecurityCheck(selectedOrder.id)}
                  disabled={processing}
                  className="w-full flex items-center justify-center px-4 py-3 bg-yellow-500 text-white rounded-lg hover:bg-yellow-600 disabled:opacity-50 transition-colors"
                >
                  <ShieldOff className="w-5 h-5 mr-2" />
                  Bypass Security Check
                </button>
              </div>
            )}

          </div>
        </div>
      )}

      {showSecurityModal && selectedOrderForSecurity && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-gray-900">Security Check</h2>
              <button
                onClick={() => setShowSecurityModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="mb-4">
              <h3 className="font-medium text-gray-900 mb-2">
                Order {selectedOrderForSecurity.order_display_id}
              </h3>
              <p className="text-sm text-gray-600">Customer: {selectedOrderForSecurity.customers.name}</p>
              <p className="text-sm text-gray-600">Sales Rep: {selectedOrderForSecurity.assigned_user?.username || 'Unassigned'}</p>
              {selectedOrderForSecurity.vehicle_number && (
                <p className="text-sm text-gray-600">Vehicle: {selectedOrderForSecurity.vehicle_number}</p>
              )}
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Select Reasons (for incomplete checks)
              </label>
              <div className="space-y-2">
                {predefinedReasons.map((reason) => (
                  <label key={reason} className="flex items-center">
                    <input
                      type="checkbox"
                      checked={selectedReasons.includes(reason)}
                      onChange={() => handleReasonChange(reason)}
                      className="mr-2"
                    />
                    <span className="text-sm">{reason}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Additional Notes
              </label>
              <textarea
                value={securityNotes}
                onChange={(e) => setSecurityNotes(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                rows={3}
                placeholder="Add any additional notes about the security check..."
              />
            </div>

            <div className="flex space-x-3">
              <button
                type="button"
                onClick={() => {
                  setShowSecurityModal(false)
                  setSelectedOrderForSecurity(null)
                  setSecurityNotes('')
                  setSelectedReasons([])
                }}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSecurityCheck(selectedOrderForSecurity.id, 'incomplete')}
                disabled={processing}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                {processing ? 'Processing...' : 'Ok'}
              </button>
            </div>

            {/* Location 4: Security Check Modal Bypass Button - isOffHoursSriLanka removed */}
            {user?.role === 'Security Guard' && (
              <div className="mt-4 pt-4 border-t border-gray-200">
                <button
                  onClick={() => {
                    setShowSecurityModal(false)
                    handleBypassSecurityCheck(selectedOrderForSecurity.id)
                  }}
                  disabled={processing}
                  className="w-full flex items-center justify-center px-4 py-2 bg-yellow-500 text-white rounded-lg hover:bg-yellow-600 disabled:opacity-50 transition-colors"
                >
                  <ShieldOff className="w-4 h-4 mr-2" />
                  Bypass Security Check
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {showReturnModal && selectedOrderItem && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6">
            <h2 className="text-xl font-bold mb-4">Return Product to My Inventory</h2>
            <p className="mb-2 font-semibold">{selectedOrderItem.products.name}</p>
            
            {/* Show loaded vs final delivery comparison */}
            <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">Loaded Quantity:</span>
                  <span className="font-medium">{selectedOrderItem.loaded_quantity || selectedOrderItem.quantity} {selectedOrderItem.products.unit_type || 'Kg'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Final Delivery Weight:</span>
                  <span className="font-medium">{selectedOrderItem.final_delivery_weight_kg ?? 0} {selectedOrderItem.products.unit_type || 'Kg'}</span>
                </div>
                {selectedOrderItem.returned_quantity > 0 && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">Already Returned:</span>
                    <span className="font-medium text-red-600">{selectedOrderItem.returned_quantity} {selectedOrderItem.products.unit_type || 'Kg'}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-blue-300">
                  <span className="text-gray-900 font-semibold">Balance Available:</span>
                  <span className="font-bold text-green-600">
                    {((selectedOrderItem.loaded_quantity || selectedOrderItem.quantity) - (selectedOrderItem.final_delivery_weight_kg ?? 0) - (selectedOrderItem.returned_quantity || 0)).toFixed(2)} {selectedOrderItem.products.unit_type || 'Kg'}
                  </span>
                </div>
              </div>
            </div>

            <label className="block mb-2">Return Quantity ({selectedOrderItem.products.unit_type || 'Kg'}) *</label>
            <input
              type="number"
              step="0.01"
              value={returnQuantity}
              onChange={(e) => setReturnQuantity(parseFloat(e.target.value) || 0)}
              min="0.01"
              max={(selectedOrderItem.loaded_quantity || selectedOrderItem.quantity) - (selectedOrderItem.final_delivery_weight_kg ?? 0) - (selectedOrderItem.returned_quantity || 0)}
              className="w-full mb-3 px-3 py-2 border rounded"
            />

            <label className="block mb-2">Return Reason *</label>
            <textarea
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              className="w-full mb-3 px-3 py-2 border rounded"
              rows={3}
            />

            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 mb-4">
              <p className="text-xs text-yellow-800">
                <strong>Note:</strong> Returned items will be added to your "My Inventory" and can be sold as on-demand orders.
              </p>
            </div>

            <div className="flex space-x-3">
              <button onClick={() => setShowReturnModal(false)} className="flex-1 py-2 bg-gray-200 rounded hover:bg-gray-300">Cancel</button>
              <button 
                onClick={handleProcessReturn} 
                className="flex-1 py-2 bg-orange-600 text-white rounded hover:bg-orange-700 disabled:opacity-50"
                disabled={processingReturn}
              >
                {processingReturn ? 'Processing...' : 'Return to My Inventory'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPaymentConfirmationModal && currentOrderForPayment && (
        <PaymentConfirmationModal
          order={currentOrderForPayment}
          onClose={() => {
            setShowPaymentConfirmationModal(false)
            setCurrentOrderForPayment(null)
            setPaymentCollectedAmount('')
            setPaymentMethod(null)
            setPaymentError(null)
            setIsSubsequentPayment(false)
            setInitialPaymentStatus(null)
          }}
          onConfirm={handleConfirmPayment}
          onPrintBill={handlePrintBill}
          loading={processingPayment}
          is_on_demand={false}
          paymentCollectedAmount={paymentCollectedAmount}
          setPaymentCollectedAmount={setPaymentCollectedAmount}
          paymentMethod={paymentMethod}
          setPaymentMethod={setPaymentMethod}
          paymentError={paymentError}
          allowPartialPayment={allowPartialPayment}
          isSubsequentPayment={isSubsequentPayment}
          orderDeliveryDate={currentOrderForPayment.delivery_date}
          initialPaymentStatus={initialPaymentStatus}
          onFinalDeliveryWeightChange={(itemId, weight) => {
            setFinalDeliveryWeights(prev => ({
              ...prev,
              [itemId]: weight
            }))
          }}
          finalDeliveryWeights={finalDeliveryWeights}
        />
      )}

      {/* Security Check Modal */}
      {showSecurityCheckModal && selectedOrderForSecurityCheck && (
        <SecurityCheckModal
          order={selectedOrderForSecurityCheck as any}
          onClose={() => setShowSecurityCheckModal(false)}
          onConfirm={handleSecurityCheckConfirm}
          loading={securityCheckLoading}
        />
      )}

      {/* Final Delivery Weight Modal */}
      {showWeightModal && selectedOrderForWeights && (
        <FinalDeliveryWeightModal
          order={selectedOrderForWeights}
          onClose={handleCloseWeightModal}
          onWeightsSaved={handleWeightsSaved}
          loading={processing}
        />
      )}

      {/* Loaded Quantity Modal */}
      {selectedOrderForLoadedQuantity && (
        <LoadedQuantityModal
          order={selectedOrderForLoadedQuantity}
          onClose={() => setSelectedOrderForLoadedQuantity(null)}
          onConfirm={handleUpdateLoadedQuantities}
          loading={loadedQuantityLoading}
        />
      )}

      {/* Tax Invoice Modal */}
      {showTaxInvoiceModal && selectedOrderWithInvoice && DELIVERED_STATUSES_FOR_TAX_INVOICE.includes(selectedOrderWithInvoice.status) && (
        <TaxInvoiceModal
          order={selectedOrderWithInvoice}
          onClose={() => {
            setShowTaxInvoiceModal(false)
            setSelectedOrderWithInvoice(null)
          }}
        />
      )}

      {/* Step 5: Render TransferOrderModal */}
      {transferringOrder && (
        <TransferOrderModal
          order={transferringOrder as any}
          currentUserId={user.id}
          onClose={() => setTransferringOrder(null)}
          onTransferSuccess={(newAssigneeUsername) => {
            setTransferringOrder(null)
            fetchOrders()
          }}
        />
      )}

      {/* D) Add the toast UI element */}
      {emailToast && (
        <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg text-sm font-medium transition-all
          ${emailToast.type === 'success' ? 'bg-green-600 text-white' : 'bg-amber-500 text-white'}`}>
          {emailToast.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {emailToast.message}
        </div>
      )}
    </div>
  )
}