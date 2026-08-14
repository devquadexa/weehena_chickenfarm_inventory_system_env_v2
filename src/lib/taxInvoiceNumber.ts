import { supabase } from './supabase'

/**
 * Generates (or retrieves existing) tax invoice number for an order.
 * Format: 26Apr_wAAA_001
 *   - 26   = 2-digit year from delivery_date
 *   - Apr  = 3-letter month from delivery_date
 *   - w    = literal 'w' prefix for "Weehena"
 *   - AAA  = first 3 letters of sales rep username, UPPERCASED
 *   - 001  = sequential counter, resets each new month
 *
 * Falls back to 'UNK' for rep name if no assigned_user present.
 * Falls back to created_at if no delivery_date present.
 */
export async function getOrCreateTaxInvoiceNo(order: any): Promise<string | null> {
  // Determine the date to use
  const dateStr = order.delivery_date || order.created_at
  const date = new Date(dateStr)

  // Get sales rep name - from assigned_user.username OR fallback
  const salesRepUsername: string =
    order.assigned_user?.username ||
    order.assigned_to_user?.username ||
    'Unknown'

  // Add console.log before RPC call to print values being passed
  console.log('Calling generate_tax_invoice_no with:', {
    orderId: order.id,
    salesRepUsername,
    p_delivery_date: date.toISOString().split('T')[0]
  })

  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise(resolve => setTimeout(resolve, 300 * attempt))
    }

    // Call the Postgres function via Supabase RPC
    const { data, error } = await supabase.rpc('generate_tax_invoice_no', {
      p_order_id: order.id,
      p_delivery_date: date.toISOString().split('T')[0],  // YYYY-MM-DD
      p_sales_rep: salesRepUsername,
    })

    if (!error) return data as string

    // If duplicate key (race condition), retry - the DB may have it now
    if (error.code === '23505' || error.message?.includes('duplicate key')) {
      // Fetch the existing invoice directly
      const { data: existing } = await supabase
        .from('tax_invoices')
        .select('tax_invoice_no')
        .eq('order_id', order.id)
        .single()
      if (existing?.tax_invoice_no) return existing.tax_invoice_no
      // If still not found, loop and retry the RPC
      continue
    }

    console.error('Tax invoice generation failed:', {
      error: error.message,
      orderId: order.id,
      salesRepUsername,
      delivery_date: date.toISOString().split('T')[0]
    })
    return null
  }

  return null
}