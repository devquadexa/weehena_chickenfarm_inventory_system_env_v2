import { supabase } from '../lib/supabase'

export interface InventoryCalculations {
  issue_qty_kg: number
  bag_weight_kg: number
  sale_qty_kg: number
  return_qty_kg: number
  balance_qty_kg: number
}

export interface ReturnItemDetail {
  return_item: string
  weight_kg: number
  source: 'sales_order' | 'on_demand_order'
}

/**
 * Calculate inventory quantities from orders and on-demand assignments
 */
export const calculateInventoryForDate = async (
  salesRepId: string,
  reportDate: string
): Promise<InventoryCalculations> => {
  const dateStart = `${reportDate}T00:00:00`
  const dateEnd = `${reportDate}T23:59:59`

  // Fetch sales orders with items
  const { data: orders } = await supabase
    .from('orders')
    .select(`
      id,
      order_items (
        loaded_quantity,
        final_delivery_weight_kg,
        returned_quantity,
        bag_weight,
        not_available,
        products (
          categories (
            category_name
          )
        )
      )
    `)
    .eq('assigned_to', salesRepId)
    .in('status', ['Delivered', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected'])
    .gte('completed_at', `${reportDate}T00:00:00`)
    .lte('completed_at', `${reportDate}T23:59:59`)

  // Fetch on-demand assignments for the date
  const { data: assignments } = await supabase
    .from('on_demand_assignments')
    .select(`
      id,
      on_demand_assignment_items (
        assigned_quantity,
        returned_quantity
      )
    `)
    .eq('sales_rep_id', salesRepId)
    .eq('assignment_date', reportDate)

  // Fetch on-demand orders for the date
  const { data: onDemandOrders } = await supabase
    .from('on_demand_orders')
    .select('quantity_sold, on_demand_assignment_item_id')
    .eq('sales_rep_id', salesRepId)
    .gte('sale_date', dateStart)
    .lte('sale_date', dateEnd)

  // Calculate Issue Quantity (Loaded + Assigned)
  let salesLoaded = 0
  let salesBagWeight = 0
  let salesFinalWeight = 0
  let salesReturns = 0

  if (orders) {
    orders.forEach((order: any) => {
      if (order.order_items) {
        order.order_items.forEach((item: any) => {
          // Skip products marked as Not Available — they were never loaded, so they
          // must not contribute to Issue, Bag Weight, Sale, or Return quantities.
          if (item.not_available) return;

          salesLoaded += Number(item.loaded_quantity || 0)
          salesBagWeight += Number(item.bag_weight || 0)
          
          const categoryName = item.products?.categories?.category_name
          const isSausageProduct = categoryName === 'Sausages'

          let itemQty = 0
          if (isSausageProduct) {
            // For sausages, use loaded_quantity (units) * bag_weight
            itemQty = Number(item.loaded_quantity || 0) * Number(item.bag_weight || 1)
          } else {
            // For non-sausages, use final_delivery_weight_kg with fallback to
            // loaded_quantity so this matches the Orders table Sales (Kg) column.
            itemQty = Number(item.final_delivery_weight_kg || item.loaded_quantity || 0)
          }
          salesFinalWeight += itemQty
          
          salesReturns += Number(item.returned_quantity || 0)
        })
      }
    })
  }

  let onDemandAssigned = 0
  let onDemandReturns = 0

  if (assignments) {
    assignments.forEach((assignment: any) => {
      if (assignment.on_demand_assignment_items) {
        assignment.on_demand_assignment_items.forEach((item: any) => {
          onDemandAssigned += Number(item.assigned_quantity || 0)
          onDemandReturns += Number(item.returned_quantity || 0)
        })
      }
    })
  }

  let onDemandSold = 0
  if (onDemandOrders) {
    onDemandOrders.forEach((order: any) => {
      onDemandSold += Number(order.quantity_sold || 0)
    })
  }

  const issue_qty_kg = salesLoaded + onDemandAssigned
  const bag_weight_kg = salesBagWeight  // On-demand doesn't have bag weight typically
  const sale_qty_kg = salesFinalWeight + onDemandSold
  const return_qty_kg = salesReturns + onDemandReturns
  const balance_qty_kg = issue_qty_kg - (sale_qty_kg + return_qty_kg)

  return {
    issue_qty_kg,
    bag_weight_kg,
    sale_qty_kg,
    return_qty_kg,
    balance_qty_kg
  }
}

/**
 * Fetch return items details for auto-population
 */
export const fetchReturnItems = async (
  salesRepId: string,
  reportDate: string
): Promise<ReturnItemDetail[]> => {
  const dateStart = `${reportDate}T00:00:00`
  const dateEnd = `${reportDate}T23:59:59`
  const returnItems: ReturnItemDetail[] = []

  // Fetch sales order returns
  const { data: orders } = await supabase
    .from('orders')
    .select(`
      id,
      order_items (
        returned_quantity,
        products (name)
      )
    `)
    .eq('assigned_to', salesRepId)
    .in('status', ['Delivered', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected'])
    .gte('completed_at', `${reportDate}T00:00:00`)
    .lte('completed_at', `${reportDate}T23:59:59`)

  if (orders) {
    orders.forEach((order: any) => {
      if (order.order_items) {
        order.order_items.forEach((item: any) => {
          if (item.returned_quantity > 0 && item.products) {
            returnItems.push({
              return_item: item.products.name,
              weight_kg: Number(item.returned_quantity),
              source: 'sales_order'
            })
          }
        })
      }
    })
  }

  // Fetch on-demand assignment returns
  const { data: assignments } = await supabase
    .from('on_demand_assignments')
    .select(`
      id,
      on_demand_assignment_items (
        returned_quantity,
        products (name)
      )
    `)
    .eq('sales_rep_id', salesRepId)
    .eq('assignment_date', reportDate)

  if (assignments) {
    assignments.forEach((assignment: any) => {
      if (assignment.on_demand_assignment_items) {
        assignment.on_demand_assignment_items.forEach((item: any) => {
          if (item.returned_quantity > 0 && item.products) {
            returnItems.push({
              return_item: item.products.name,
              weight_kg: Number(item.returned_quantity),
              source: 'on_demand_order'
            })
          }
        })
      }
    })
  }

  return returnItems
}

/**
 * Generate products summary string from order items
 */
export const generateProductsSummary = (orderItems: any[]): string => {
  if (!orderItems || orderItems.length === 0) return ''
  
  const summaries = orderItems.map((item: any) => {
    const productName = item.products?.name || 'Unknown Product'
    const quantity = Number(item.final_delivery_weight_kg || item.quantity || 0)
    return `${productName} ${quantity.toFixed(2)}kg`
  })
  
  return summaries.join(' + ')
}