// src/components/TransferAcceptanceNotification.tsx
import React, { useState, useEffect, useCallback } from 'react'
import { CheckCircle, XCircle, ArrowRightLeft, User, Package, Clock, FileText } from 'lucide-react'
import { supabase, OrderTransferNotification } from '../lib/supabase'

// ─────────────────────────────────────────────
// Hook: exportable count for the bell badge
// ─────────────────────────────────────────────
export function useTransferNotificationCount(userId: string | undefined): number {
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!userId) return

    const fetchCount = async () => {
      const { count: c, error } = await supabase
        .from('order_transfer_notifications')
        .select('*', { count: 'exact', head: true })
        .eq('to_user_id', userId)
        .eq('status', 'pending')

      if (!error) setCount(c || 0)
    }

    fetchCount()

    const channel = supabase
      .channel(`transfer_notif_count_${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'order_transfer_notifications',
          filter: `to_user_id=eq.${userId}`,
        },
        () => fetchCount()
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId])

  return count
}

// ─────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────
interface TransferAcceptanceNotificationProps {
  userId: string
  onAccepted: () => void
}

const TransferAcceptanceNotification: React.FC<TransferAcceptanceNotificationProps> = ({
  userId,
  onAccepted,
}) => {
  const [notifications, setNotifications] = useState<OrderTransferNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [responding, setResponding] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [justActioned, setJustActioned] = useState<{ id: string; type: 'accepted' | 'declined' } | null>(null)

  const fetchNotifications = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('order_transfer_notifications')
        .select(`
          id,
          order_id,
          from_user_id,
          to_user_id,
          notes,
          status,
          created_at,
          responded_at,
          from_user:users!order_transfer_notifications_from_user_id_fkey(username, first_name, last_name),
          order:orders!order_transfer_notifications_order_id_fkey(order_display_id, customers(name))
        `)
        .eq('to_user_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })

      if (error) throw error
      setNotifications((data as OrderTransferNotification[]) || [])
    } catch (err) {
      console.error('Failed to fetch transfer notifications:', err)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    fetchNotifications()

    const channel = supabase
      .channel(`transfer_notif_list_${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'order_transfer_notifications',
          filter: `to_user_id=eq.${userId}`,
        },
        () => fetchNotifications()
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [fetchNotifications, userId])

  const handleAccept = async (notification: OrderTransferNotification) => {
    setResponding(notification.id)
    setActionError(null)

    try {
      const { error: notifError } = await supabase
        .from('order_transfer_notifications')
        .update({ status: 'accepted', responded_at: new Date().toISOString() })
        .eq('id', notification.id)

      if (notifError) throw notifError

    const { error: orderError } = await supabase
      .from('orders')
      .update({
        assigned_to: userId,
        transfer_status: 'transferred_out',
        transferred_from_user_id: notification.from_user_id,
        transferred_from_username: notification.from_user?.username || null,
        transferred_to_pending: null,
        transferred_to_username: null,
      })
      .eq('id', notification.order_id)


      if (orderError) throw orderError

      const { error: auditError } = await supabase
        .from('order_transfers')
        .insert([{
          order_id: notification.order_id,
          transferred_from: notification.from_user_id,
          transferred_to: userId,
          notes: notification.notes || null,
        }])

      if (auditError) throw auditError

      setJustActioned({ id: notification.id, type: 'accepted' })
      setTimeout(() => {
        setNotifications((prev) => prev.filter((n) => n.id !== notification.id))
        setJustActioned(null)
        onAccepted()
      }, 1000)
    } catch (err: any) {
      setActionError(err?.message || 'Failed to accept transfer. Please try again.')
    } finally {
      setResponding(null)
    }
  }

  const handleDecline = async (notification: OrderTransferNotification) => {
    setResponding(notification.id)
    setActionError(null)

    try {
      const { error: notifError } = await supabase
        .from('order_transfer_notifications')
        .update({ status: 'declined', responded_at: new Date().toISOString() })
        .eq('id', notification.id)

      if (notifError) throw notifError

      const { error: orderError } = await supabase
        .from('orders')
        .update({
          transfer_status: 'none',
          transferred_to_pending: null,
          transferred_to_username: null,
        })
        .eq('id', notification.order_id)

      if (orderError) throw orderError

      setJustActioned({ id: notification.id, type: 'declined' })
      setTimeout(() => {
        setNotifications((prev) => prev.filter((n) => n.id !== notification.id))
        setJustActioned(null)
      }, 1000)
    } catch (err: any) {
      setActionError(err?.message || 'Failed to decline transfer. Please try again.')
    } finally {
      setResponding(null)
    }
  }

  const formatTimeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h ago`
    return `${Math.floor(hrs / 24)}d ago`
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-2">
        <div className="w-5 h-5 border-2 border-gray-200 border-t-amber-500 rounded-full animate-spin" />
        <span className="text-xs text-gray-400">Loading transfer requests...</span>
      </div>
    )
  }

  if (notifications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center px-4">
        <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center mb-3">
          <ArrowRightLeft className="w-5 h-5 text-gray-400" />
        </div>
        <p className="text-sm font-medium text-gray-600">No pending transfer requests</p>
        <p className="text-xs text-gray-400 mt-1">When another rep sends you an order, it will appear here.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {actionError && (
        <div className="flex items-start gap-2 px-3 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          <XCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-red-500" />
          {actionError}
        </div>
      )}

      {notifications.map((notification) => {
        const isResponding = responding === notification.id
        const actioned = justActioned?.id === notification.id
        const senderName = notification.from_user
          ? `${notification.from_user.first_name} ${notification.from_user.last_name}`.trim() ||
            notification.from_user.username
          : 'Unknown'
        const senderUsername = notification.from_user?.username || ''
        const orderDisplayId = notification.order?.order_display_id || '—'
        const customerName = notification.order?.customers?.name || '—'

        return (
          <div
            key={notification.id}
            className={`rounded-xl border transition-all duration-500 overflow-hidden
              ${actioned && justActioned?.type === 'accepted'
                ? 'border-green-300 bg-green-50 scale-95 opacity-60'
                : actioned && justActioned?.type === 'declined'
                ? 'border-gray-200 bg-gray-50 scale-95 opacity-40'
                : 'border-amber-200 bg-white shadow-sm hover:shadow-md'
              }`}
          >
            <div className="flex items-center justify-between px-4 py-2.5 bg-amber-50 border-b border-amber-100">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 bg-amber-500 rounded-lg flex items-center justify-center flex-shrink-0">
                  <ArrowRightLeft className="w-3 h-3 text-white" />
                </div>
                <span className="text-xs font-semibold text-amber-800 uppercase tracking-wide">
                  Transfer Request
                </span>
              </div>
              <div className="flex items-center gap-1 text-xs text-amber-600">
                <Clock className="w-3 h-3" />
                {formatTimeAgo(notification.created_at)}
              </div>
            </div>

            <div className="px-4 py-3 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="w-7 h-7 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Package className="w-3.5 h-3.5 text-blue-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-400 mb-0.5">Order</p>
                  <p className="text-sm font-semibold text-gray-800 leading-tight">{orderDisplayId}</p>
                  <p className="text-xs text-gray-500 truncate">{customerName}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-7 h-7 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5 text-gray-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-400 mb-0.5">From</p>
                  <p className="text-sm font-semibold text-gray-800 leading-tight">{senderName}</p>
                  {senderUsername && senderName !== senderUsername && (
                    <p className="text-xs text-gray-500">@{senderUsername}</p>
                  )}
                </div>
              </div>

              {notification.notes && (
                <div className="flex items-start gap-3">
                  <div className="w-7 h-7 bg-gray-100 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                    <FileText className="w-3.5 h-3.5 text-gray-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-400 mb-0.5">Note</p>
                    <p className="text-xs text-gray-600 leading-relaxed">{notification.notes}</p>
                  </div>
                </div>
              )}
            </div>

            {!actioned && (
              <div className="px-4 pb-4 flex gap-2.5">
                <button
                  onClick={() => handleDecline(notification)}
                  disabled={isResponding}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-gray-600 bg-gray-100 border border-gray-200 rounded-lg hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isResponding ? (
                    <div className="w-3.5 h-3.5 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  Decline
                </button>
                <button
                  onClick={() => handleAccept(notification)}
                  disabled={isResponding}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm"
                >
                  {isResponding ? (
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <CheckCircle className="w-3.5 h-3.5" />
                  )}
                  Accept
                </button>
              </div>
            )}

            {actioned && (
              <div className={`px-4 pb-4 flex items-center justify-center gap-2 text-sm font-semibold
                ${justActioned?.type === 'accepted' ? 'text-green-700' : 'text-gray-500'}`}>
                {justActioned?.type === 'accepted' ? (
                  <><CheckCircle className="w-4 h-4" /> Accepted — order added to your list</>
                ) : (
                  <><XCircle className="w-4 h-4" /> Declined</>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default TransferAcceptanceNotification