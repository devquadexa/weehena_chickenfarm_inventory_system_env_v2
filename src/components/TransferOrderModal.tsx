// src/components/TransferOrderModal.tsx
import React, { useState, useEffect, useRef } from 'react'
import { X, ArrowRightLeft, Search, User, AlertCircle, CheckCircle, ChevronDown } from 'lucide-react'
import { supabase, Order } from '../lib/supabase'

interface SalesRep {
  id: string
  username: string
  first_name: string
  last_name: string
}

interface TransferOrderModalProps {
  order: Order & {
    customers: { name: string }
    assigned_user?: { username: string }
  }
  currentUserId: string
  onClose: () => void
  onTransferSuccess: (newAssigneeUsername: string) => void
}

const TransferOrderModal: React.FC<TransferOrderModalProps> = ({
  order,
  currentUserId,
  onClose,
  onTransferSuccess,
}) => {
  const [salesReps, setSalesReps] = useState<SalesRep[]>([])
  const [filteredReps, setFilteredReps] = useState<SalesRep[]>([])
  const [selectedRep, setSelectedRep] = useState<SalesRep | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const [loadingReps, setLoadingReps] = useState(true)
  const [transferring, setTransferring] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  // Fetch all other sales reps on mount
  useEffect(() => {
    const fetchSalesReps = async () => {
      setLoadingReps(true)
      try {
        const { data, error: fetchError } = await supabase
          .from('users')
          .select('id, username, first_name, last_name')
          .eq('role', 'Sales Rep')
          .neq('id', currentUserId)
          .order('username')

        if (fetchError) throw fetchError
        setSalesReps(data || [])
        setFilteredReps(data || [])
      } catch (err) {
        setError('Failed to load sales representatives. Please try again.')
      } finally {
        setLoadingReps(false)
      }
    }

    fetchSalesReps()
  }, [currentUserId])

  // Filter reps by search term
  useEffect(() => {
    if (!searchTerm.trim()) {
      setFilteredReps(salesReps)
    } else {
      const lower = searchTerm.toLowerCase()
      setFilteredReps(
        salesReps.filter(
          (rep) =>
            rep.username.toLowerCase().includes(lower) ||
            rep.first_name.toLowerCase().includes(lower) ||
            rep.last_name.toLowerCase().includes(lower)
        )
      )
    }
  }, [searchTerm, salesReps])

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Focus search when dropdown opens
  useEffect(() => {
    if (dropdownOpen && searchRef.current) {
      setTimeout(() => searchRef.current?.focus(), 50)
    }
  }, [dropdownOpen])

  const handleSelectRep = (rep: SalesRep) => {
    setSelectedRep(rep)
    setDropdownOpen(false)
    setSearchTerm('')
    setError(null)
  }

  const handleTransfer = async () => {
    if (!selectedRep) return
    setTransferring(true)
    setError(null)

    try {
      // Step 1: Insert into order_transfer_notifications
      const { error: notificationError } = await supabase
        .from('order_transfer_notifications')
        .insert([{
          from_user_id: currentUserId,
          to_user_id: selectedRep.id,
          order_id: order.id,
          notes: notes.trim() || null,
          status: 'pending'
        }])

      if (notificationError) throw notificationError

      // Step 2: Update orders - set transfer_status and related fields
      const { error: updateError } = await supabase
        .from('orders')
        .update({ 
          transfer_status: 'pending_acceptance',
          transferred_to_pending: selectedRep.id,
          transferred_to_username: selectedRep.username
        })
        .eq('id', order.id)
        .in('status', ['Assigned', 'Products Loaded'])
        .eq('transfer_status', 'none')

      if (updateError) throw updateError

      // Show success briefly then notify parent
      setSuccess(true)
      setTimeout(() => {
        onTransferSuccess(selectedRep.username)
      }, 1200)
    } catch (err: any) {
      const message = err?.message || 'Transfer request failed. Please try again.'
      if (message.includes('not found') || message.includes('0 rows')) {
        setError('This order can no longer be transferred. It may have already been updated.')
      } else {
        setError(message)
      }
      setTransferring(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black bg-opacity-50 backdrop-blur-sm"
        onClick={!transferring ? onClose : undefined}
      />

      {/* Modal */}
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100"
          style={{ background: 'linear-gradient(135deg, #1a2e4a 0%, #1e3a5f 100%)' }}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-white bg-opacity-20 rounded-xl flex items-center justify-center">
              <ArrowRightLeft className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-white font-semibold text-base leading-tight">Transfer Order</h2>
              <p className="text-blue-200 text-xs mt-0.5">Reassign to another sales rep</p>
            </div>
          </div>
          {!transferring && !success && (
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-blue-200 hover:text-white hover:bg-white hover:bg-opacity-10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="px-6 py-5 flex-1 overflow-y-auto">

          {success ? (
            // Success state
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mb-4">
                <CheckCircle className="w-7 h-7 text-green-600" />
              </div>
              <h3 className="text-gray-900 font-semibold text-base mb-1">Transfer Successful</h3>
              <p className="text-gray-500 text-sm">
                Order <span className="font-semibold text-gray-700">{order.order_display_id}</span> transfer request sent to{' '}
                <span className="font-semibold text-gray-700">{selectedRep?.username}</span>.
              </p>
              <p className="text-gray-500 text-sm mt-1">
                Waiting for {selectedRep?.username} to accept.
              </p>
            </div>
          ) : (
            <>
              {/* Order Summary Card */}
              <div className="bg-gray-50 rounded-xl border border-gray-200 px-4 py-3 mb-5">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Order Details</p>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-500">Order ID</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                      {order.order_display_id}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-500">Customer</span>
                    <span className="text-sm font-medium text-gray-800">{order.customers?.name}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-500">Status</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
                      {order.status}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-500">Currently Assigned</span>
                    <span className="text-sm font-medium text-gray-800">
                      {order.assigned_user?.username || 'You'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Select Sales Rep */}
              <div className="mb-4">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Transfer To <span className="text-red-500">*</span>
                </label>

                {loadingReps ? (
                  <div className="flex items-center justify-center h-10 bg-gray-50 border border-gray-200 rounded-lg">
                    <div className="w-4 h-4 border-2 border-gray-300 border-t-blue-500 rounded-full animate-spin mr-2" />
                    <span className="text-sm text-gray-500">Loading reps...</span>
                  </div>
                ) : salesReps.length === 0 ? (
                  <div className="flex items-center gap-2 h-10 bg-orange-50 border border-orange-200 rounded-lg px-3">
                    <AlertCircle className="w-4 h-4 text-orange-500 flex-shrink-0" />
                    <span className="text-sm text-orange-700">No other sales representatives available.</span>
                  </div>
                ) : (
                  <div ref={dropdownRef} className="relative">
                    {/* Trigger button */}
                    <button
                      type="button"
                      onClick={() => setDropdownOpen((prev) => !prev)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border text-sm transition-colors ${
                        selectedRep
                          ? 'border-blue-400 bg-blue-50 text-gray-800'
                          : 'border-gray-300 bg-white text-gray-400 hover:border-gray-400'
                      } focus:outline-none focus:ring-2 focus:ring-blue-400`}
                    >
                      {selectedRep ? (
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 bg-blue-600 rounded-full flex items-center justify-center flex-shrink-0">
                            <User className="w-3 h-3 text-white" />
                          </div>
                          <div className="text-left">
                            <span className="font-medium text-gray-800">{selectedRep.username}</span>
                            {(selectedRep.first_name || selectedRep.last_name) && (
                              <span className="text-gray-500 ml-1.5 text-xs">
                                ({selectedRep.first_name} {selectedRep.last_name})
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span>Select a sales representative...</span>
                      )}
                      <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {/* Dropdown panel */}
                    {dropdownOpen && (
                      <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
                        {/* Search inside dropdown */}
                        <div className="p-2 border-b border-gray-100">
                          <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                            <Search className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                            <input
                              ref={searchRef}
                              type="text"
                              value={searchTerm}
                              onChange={(e) => setSearchTerm(e.target.value)}
                              placeholder="Search by name or username..."
                              className="flex-1 text-sm bg-transparent border-none outline-none text-gray-700 placeholder-gray-400"
                            />
                            {searchTerm && (
                              <button onClick={() => setSearchTerm('')} className="text-gray-400 hover:text-gray-600">
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Rep list */}
                        <div className="max-h-44 overflow-y-auto">
                          {filteredReps.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-5 text-gray-400">
                              <Search className="w-5 h-5 mb-1" />
                              <span className="text-xs">No reps match your search</span>
                            </div>
                          ) : (
                            filteredReps.map((rep) => (
                              <button
                                key={rep.id}
                                type="button"
                                onClick={() => handleSelectRep(rep)}
                                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50 transition-colors ${
                                  selectedRep?.id === rep.id ? 'bg-blue-50' : ''
                                }`}
                              >
                                <div className="w-7 h-7 bg-gray-200 rounded-full flex items-center justify-center flex-shrink-0">
                                  <User className="w-3.5 h-3.5 text-gray-500" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium text-gray-800 truncate">{rep.username}</p>
                                  {(rep.first_name || rep.last_name) && (
                                    <p className="text-xs text-gray-500 truncate">
                                      {rep.first_name} {rep.last_name}
                                    </p>
                                  )}
                                </div>
                                {selectedRep?.id === rep.id && (
                                  <CheckCircle className="w-4 h-4 text-blue-600 flex-shrink-0" />
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Notes */}
              <div className="mb-4">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Notes <span className="text-gray-400 font-normal">(optional)</span>
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Reason for transfer, e.g. unavailable today, area conflict..."
                  rows={3}
                  maxLength={300}
                  className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-blue-400 placeholder-gray-400 text-gray-700"
                />
                <p className="text-right text-xs text-gray-400 mt-1">{notes.length}/300</p>
              </div>

              {/* Error message */}
              {error && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg mb-4">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-red-700">{error}</p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!success && (
          <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex items-center justify-end gap-3">
            <button
              onClick={onClose}
              disabled={transferring}
              className="px-4 py-2 text-sm font-medium text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleTransfer}
              disabled={!selectedRep || transferring || loadingReps || salesReps.length === 0}
              className="inline-flex items-center px-5 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-1"
            >
              {transferring ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
                  Transferring...
                </>
              ) : (
                <>
                  <ArrowRightLeft className="w-4 h-4 mr-2" />
                  Send Transfer Request
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default TransferOrderModal