import { createClient } from '@supabase/supabase-js'

let supabase: any = null
let supabaseInitError: string | null = null

try {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    const errorMessage = 'Missing Supabase environment variables. Please check your .env file and ensure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set correctly.'
    console.error('Missing Supabase environment variables:', {
      url: supabaseUrl ? 'Present' : 'Missing',
      key: supabaseAnonKey ? 'Present' : 'Missing'
    })
    throw new Error(errorMessage)
  }

  // Validate URL format
  try {
    new URL(supabaseUrl)
  } catch (error) {
    const errorMessage = `Invalid Supabase URL format: ${supabaseUrl}. Please ensure VITE_SUPABASE_URL is a valid URL (e.g., https://your-project-ref.supabase.co)`
    console.error('Invalid Supabase URL:', supabaseUrl)
    throw new Error(errorMessage)
  }

  // Validate API key format (basic check)
  if (supabaseAnonKey.length < 50) {
    const errorMessage = `Invalid Supabase ANON key format. Expected 50+ characters, got ${supabaseAnonKey.length}. Please ensure your Supabase ANON key is correct.`
    console.error('Invalid Supabase API key length:', supabaseAnonKey.length)
    console.error('Expected length: 50+ characters, got:', supabaseAnonKey.length)
    console.error('Current key starts with:', supabaseAnonKey.substring(0, 20) + '...')
    throw new Error(errorMessage)
  }

  supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce'
    },
    db: {
      schema: 'public'
    },
    realtime: {
      params: {
        eventsPerSecond: 10
      }
    },
  })
} catch (error) {
  console.error('Failed to initialize Supabase client:', error)
  supabaseInitError = error instanceof Error ? error.message : 'Unknown error occurred during Supabase initialization'
  supabase = null
}

export { supabase, supabaseInitError }

// =======================
// === Type Interfaces ===
// =======================

// src/lib/supabase.ts
export interface Product {
  id: string
  product_id?: string
  name: string
  category: string
  category_id?: string
  sku: string
  quantity: number
  price_cash: number
  price_credit: number
  price_dealer_cash: number
  price_dealer_credit: number
  price_hotel_non_vat: number
  price_hotel_vat: number
  price_farm_shop: number
  price_key_outlet: number
  threshold: number
  created_at: string
  unit_type: 'Kg' | 'g' | 'Packs'
  weight_per_pack_kg?: number | null
  grams_per_unit?: number | null // NEW FIELD
  categories?: {
    category_id: string;
    category_name: string;
    category_display_id: string;
    category_code: string;
    description: string;
    status: boolean;
    created_at: string;
    updated_at: string;
  };
  // Added category property as requested
  category?: {
    category_id: string;
    category_name: string;
    category_code: string;
  };
}

export interface Category {
  category_id: string
  category_name: string
  category_display_id: string
  category_code: string
  description: string
  status: boolean
  created_at: string
  updated_at: string
}

export interface CustomerArea {
  id: string
  area_name: string
  area_code: string
  created_at: string
  updated_at: string
}

export interface Customer {
  id: string
  name: string
  customer_display_id: string
  address: string
  email?: string
  phone_number: string
  payment_category: string
  created_at: string
  vat_status: 'VAT' | 'Non-VAT'
  tin_number?: string | null
  customer_area_id?: string | null
  customer_areas?: CustomerArea
  max_partial_payment_orders?: number | null
  max_no_payment_orders?: number | null
  place_of_supply?: string | null 
}


export interface ContactPerson {
  id: string
  customer_id: string
  name: string
  phone_number: string
  created_at: string
}

export interface Order {
  id: string
  customer_id: string
  order_display_id: string
  purchase_order_id?: string | null
  status:
    | 'Pending'
    | 'Assigned'
    | 'Products Loaded'
    | 'Product Reloaded'
    | 'Security Check Incomplete'
    | 'Security Checked'
    | 'Departed Farm'
    | 'Delivered'
    | 'Cancelled'
    | 'Completed'
    | 'Security Check Bypassed Due to Off Hours'
    | 'Delivered - Payment Partially Collected'
    | 'Delivered - Payment Not Collected'
  created_by: string
  created_at: string
  updated_at: string
  completed_at?: string
  assigned_to: string | null
  completed_by: string | null
  security_check_status: 'pending' | 'completed' | 'incomplete' | 'bypassed'
  security_check_notes: string | null
  vehicle_number: string | null
  payment_method?: 'Net' | 'Cash' | 'Cheque' | 'Credit Card' | 'Bank Transfer' | null
  receipt_no?: string | null
  payment_status?: 'fully_paid' | 'partially_paid' | 'unpaid'
  collected_amount?: number | null
  total_amount: number
  vat_amount: number
  is_vat_applicable: boolean
  order_items: OrderItem[];
  assigned_user?: { username: string };
  completed_user?: { username: string };
  order_payments?: OrderPayment[];
  loaded_quantities_status?: 'not_started' | 'draft' | 'completed';
  final_delivery_weight_locked?: boolean;
  transfer_status?: 'none' | 'pending_acceptance' | 'transferred_out'
  transferred_to_pending?: string | null
  transferred_to_username?: string | null
  transferred_from_user_id?: string | null
  transferred_from_username?: string | null
}

// Extended OrderItem interface as requested
export interface OrderItem {
  id: string;
  order_id: string;
  item_id: string;
  quantity: number;
  price: number;
  discount?: number;
  returned_quantity?: number;
  actual_quantity_after_security_check?: number;
  final_delivery_weight_kg?: number;
  loaded_quantity?: number;
  bag_weight?: number;
  bag_weight_unit?: 'g' | 'kg'
  loaded_quantity_updated_by?: string;
  loaded_quantity_updated_at?: string;
  inventory_reduced?: boolean;  // ADD THIS LINE
  previous_loaded_quantity?: number;  // ADD THIS LINE
  bag_count?: number;  // ADD THIS LINE
  bag_count_updated_by?: string;  // ADD THIS LINE
  bag_count_updated_at?: string;  // ADD THIS LINE
  not_available?: boolean;
  products?: Product;
}

// New interface: OrderItemWithDeliveryWeight as requested
export interface OrderItemWithDeliveryWeight extends OrderItem {
  final_delivery_weight_kg?: number | null
  category_id?: string | null
  category_name?: string | null
  products?: Product & {
    categories?: {
      category_id: string
      category_name: string
      category_code: string
    }
  }
}

export interface User {
  id: string
  username: string
  password_hash: string
  role: 'Super Admin' | 'Admin' | 'Sales Rep' | 'Security Guard' | 'Order Manager' | 'Finance Admin'
  device_id: string
  first_login: boolean
  created_at: string
  email?: string
  title: 'Mr' | 'Mrs' | 'Ms' | 'Dr'
  first_name: string
  last_name: string
  employee_id?: string
  phone_number: string
}

export interface BatchRecord {
  id: string
  product_id: string
  batch_number: string
  quantity: number
  expiry_date?: string
  created_at: string
}

export interface PriceHistory {
  id: string
  product_id: string
  old_price: number
  new_price: number
  changed_by: string
  changed_at: string
}

export interface OnDemandAssignment {
  id: string
  sales_rep_id: string
  assigned_by: string
  assignment_date: string
  notes: string
  status: 'active' | 'completed' | 'cancelled'
  vehicle_number: string | null
  assignment_type: 'admin_assigned' | 'sales_rep_requested'
  created_at: string
  updated_at: string
  sales_rep?: {
    username: string
  }
  assigned_by_user?: {
    username: string
  }
  assignment_items?: OnDemandAssignmentItem[]
}

export interface OnDemandAssignmentItem {
  id: string
  on_demand_assignment_id: string
  product_id: string
  assigned_quantity: number
  sold_quantity: number
  returned_quantity: number
  created_at: string
  loaded_quantity?: number | null
  bag_weight?: number | null
  bag_count?: number | null  // ADD THIS LINE
  bag_count_updated_by?: string | null  // ADD THIS LINE
  bag_count_updated_at?: string | null  // ADD THIS LINE
  products?: Product
  on_demand_orders?: OnDemandOrder[]
}

export interface OnDemandOrder {
  id: string
  on_demand_assignment_item_id: string
  sales_rep_id: string
  customer_name: string
  customer_phone?: string
  customer_type: 'existing' | 'walk-in'
  existing_customer_id?: string
  quantity_sold: number
  selling_price: number
  total_amount: number
  sale_date: string
  on_demand_order_display_id: string
  notes: string
  created_at: string
  customers?: Customer
  payment_method?: 'Net' | 'Cash' | 'Cheque' | 'Credit Card' | 'Bank Transfer' | null
  receipt_no?: string | null
  payment_status?: 'fully_paid' | 'partially_paid' | 'unpaid'
  collected_amount?: number
  loaded_quantity?: number | null  // NEW
  bag_weight?: number | null  // NEW
  loaded_quantity_updated_by?: string | null  // NEW
  loaded_quantity_updated_at?: string | null  // NEW
  on_demand_order_payments?: OnDemandOrderPayment[]
}

export interface Vehicle {
  id: string
  vehicle_number: string
  vehicle_type: string
  capacity_cbm: number
  status: 'Available' | 'In Use' | 'Maintenance'
  sales_rep_id?: string | null
  created_at: string
  updated_at: string
}

export interface SystemSettings {
  id: string;
  vat_rate: number;
  customer_categories: string[];
  created_at: string;
  updated_at: string;
}

export interface OrderPayment {
  id: string;
  order_id: string;
  payment_date: string;
  amount: number;
  payment_method: 'Cash' | 'Net' | 'Cheque' | 'Credit Card' | 'Bank Transfer';
  receipt_no: string;
  collected_by: string;
  created_at: string;
  updated_at: string;
  cheque_number?: string | null;
  cheque_date?: string | null;
}

export interface OnDemandOrderPayment {
  id: string;
  on_demand_order_id: string;
  payment_date: string;
  amount: number;
  payment_method: 'Cash' | 'Net' | 'Cheque' | 'Credit Card' | 'Bank Transfer';
  receipt_no: string;
  collected_by: string;
  created_at: string;
  updated_at: string;
  cheque_number?: string | null;
  cheque_date?: string | null;
}

// ============================================
// === Consolidated On-Demand Order Types ===
// ============================================

export interface ConsolidatedOnDemandProduct {
  id: string;
  product_id: string;
  product_name: string;
  unit_type: 'Kg' | 'g' | 'Packs';
  sold_quantity: number;
  selling_price: number;
  total_amount: number;
}

export interface ConsolidatedOnDemandOrder {
  id: string;
  consolidated_order_display_id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  sales_rep_id: string;
  sales_rep_username: string;
  total_amount: number;
  collected_amount: number;
  remaining_amount: number;
  payment_status: 'fully_paid' | 'partially_paid' | 'unpaid';
  consolidated_date: string;
  created_at: string;
  updated_at: string;
  products: ConsolidatedOnDemandProduct[];
  on_demand_orders: OnDemandOrder[]; // Original on-demand orders included in consolidation
  customer_details?: Customer;
  sales_rep?: { username: string };
}

// Day End Report Interfaces
export interface DayEndReport {
  id: string
  sales_rep_id: string
  report_date: string
  area: string | null
  sales_rep_name: string
  drivers_name: string | null
  helpers_name: string | null
  vehicle_no: string | null
  delivery_started_time: string | null
  delivery_started_period: 'AM' | 'PM' | null
  delivery_end_time: string | null
  delivery_end_period: 'AM' | 'PM' | null
  status: 'draft' | 'submitted'
  created_at: string
  updated_at: string
  sales_rep?: { username: string; first_name: string; last_name: string }
}

export interface DayEndReportItem {
  id?: string
  day_end_report_id?: string
  order_id: string | null
  on_demand_order_id: string | null
  customer_name: string
  customer_code: string | null
  bill_no: string | null
  sales_kg: number
  cash_amount: number
  cheque_amount: number
  credit_amount: number
  order_type: 'sales_order' | 'on_demand_order'
  products_summary?: string  // ADD THIS LINE
  created_at?: string
}

export interface DayEndReportCashBreakdown {
  id: string
  day_end_report_id: string
  denomination_5000: number
  denomination_2000: number
  denomination_1000: number
  denomination_500: number
  denomination_100: number
  denomination_50: number
  denomination_20: number
  denomination_10: number
  denomination_5: number
  denomination_2: number
  total: number
  created_at: string
}

export interface DayEndReportExpenses {
  id: string
  day_end_report_id: string
  parking: number
  diesel: number
  food: number
  other: number
  total: number
  created_at: string
}

export interface DayEndReportInventory {
  issue_qty_kg: number
  weighbridge_weight_kg: number  // Keep for backward compatibility
  bag_weight_kg: number  // ADD THIS LINE
  sale_qty_kg: number
  return_qty_kg: number
  balance_qty_kg: number
}

export interface DayEndReportReturn {
  id: string
  day_end_report_id: string
  return_item: string
  weight_kg: number
  created_at: string
}

export interface DayEndReportCheques {
  id: string
  day_end_report_id: string
  number_of_cheques: number
  created_at: string
}

export interface DayEndReportWithDetails extends DayEndReport {
  items: DayEndReportItem[]
  cash_breakdown: DayEndReportCashBreakdown | null
  expenses: DayEndReportExpenses | null
  inventory: DayEndReportInventory | null
  returns: DayEndReportReturn[]
  cheques: DayEndReportCheques | null
}

// Enhanced Sales Report Interfaces
export interface EnhancedSalesReportFilter {
  salesRepIds: string[]
  productIds: string[]
  customerIds: string[]
  dateRange: {
    start: string
    end: string
  }
  orderType: 'sales_orders' | 'on_demand_orders' | 'both'
  quickDateFilter: 'today' | 'this_week' | 'this_month' | 'custom'
}

export interface SalesOrderData {
  order_id: string
  order_display_id: string
  order_type: 'sales_order' | 'on_demand_order'
  customer_id: string
  customer_name: string
  customer_code: string
  sales_rep_id: string
  sales_rep_name: string
  product_id: string
  product_name: string
  quantity: number
  unit_type: string
  price: number
  total_amount: number
  order_date: string
  payment_method: string | null
  payment_status: string | null
}

export interface SalesRepPerformance {
  sales_rep_id: string
  sales_rep_name: string
  total_orders: number
  total_revenue: number
  total_quantity_sold: number
  average_order_value: number
  sales_orders_count: number
  on_demand_orders_count: number
}

export interface ProductPerformance {
  product_id: string
  product_name: string
  unit_type: string
  total_quantity_sold: number
  total_revenue: number
  total_orders: number
  average_price: number
}

export interface CustomerPurchaseData {
  customer_id: string
  customer_name: string
  customer_code: string
  total_orders: number
  total_revenue: number
  total_quantity_purchased: number
  last_order_date: string
  primary_sales_rep_id: string
  primary_sales_rep_name: string
}

export interface DailySalesData {
  date: string
  total_revenue: number
  sales_orders_revenue: number
  on_demand_orders_revenue: number
  total_orders: number
  sales_orders_count: number
  on_demand_orders_count: number
}

export interface ChartDataset {
  label: string
  data: number[]
  backgroundColor?: string | string[]
  borderColor?: string | string[]
  borderWidth?: number
}

// ============================================
// === Order Transfer Types ===
// ============================================

export interface OrderTransfer {
  id: string
  order_id: string
  transferred_from: string
  transferred_to: string
  transferred_at: string
  notes?: string | null
  from_user?: { username: string }
  to_user?: { username: string }
}

export interface OrderTransferNotification {
  id: string
  order_id: string
  from_user_id: string
  to_user_id: string
  notes?: string | null
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
  responded_at?: string | null
  from_user?: { username: string; first_name: string; last_name: string }
  order?: { order_display_id: string; customers: { name: string } }
}