// src/components/TransferOnDemandInventoryModal.tsx
import React, { useState, useEffect, useRef } from 'react'
import { X, ArrowRightLeft, Search, User, AlertCircle, CheckCircle, ChevronDown, Package } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { WEIGHT_UNIT } from '../utils/units'

interface SalesRep {
  id: string
  username: string
  first_name: string
  last_name: string
}

interface TransferableProduct {
  id: string                    // on_demand_assignment_item.id (first item if consolidated)
  product_id: string            // actual product uuid
  name: string
  category_name?: string
  remaining_quantity: number
  loaded_quantity: number
  sold_quantity: number
  returned_quantity: number
  assignment_item_ids?: string[] // all item IDs if consolidated
}

interface TransferOnDemandInventoryModalProps {
  product: TransferableProduct
  onClose: () => void
  onTransferComplete: () => void
}

const TransferOnDemandInventoryModal: React.FC<TransferOnDemandInventoryModalProps> = ({
  product,
  onClose,
  onTransferComplete,
}) => {
  const { user } = useAuth()
  const [salesReps, setSalesReps] = useState<SalesRep[]>([])
  const [filteredReps, setFilteredReps] = useState<SalesRep[]>([])
  const [selectedRep, setSelectedRep] = useState<SalesRep | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [transferQuantity, setTransferQuantity] = useState<number | ''>('')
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
      if (!user?.id) return;          // <-- ADD THIS LINE
      setLoadingReps(true)
      try {
        const { data, error: fetchError } = await supabase
          .from('users')
          .select('id, username, first_name, last_name')
          .eq('role', 'Sales Rep')
          .neq('id', user?.id)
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
  }, [user?.id])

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

  // Focus search input when dropdown opens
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
    if (!selectedRep || !user) return
    if (!transferQuantity || transferQuantity <= 0) {
      setError('Please enter a valid transfer quantity greater than 0.')
      return
    }
    if (transferQuantity > product.remaining_quantity) {
      setError(`Cannot transfer more than the remaining quantity (${product.remaining_quantity} ${WEIGHT_UNIT}).`)
      return
    }

    setTransferring(true)
    setError(null)

    try {
      // Get all assignment item IDs for this product (handles consolidated items)
      const itemIds = product.assignment_item_ids?.length
        ? product.assignment_item_ids
        : [product.id]

      let remainingToTransfer = transferQuantity as number
      const errors: string[] = []

      // Distribute the transfer quantity across all source assignment items in order
      for (const itemId of itemIds) {
        if (remainingToTransfer <= 0) break

        // Fetch current remaining for this specific item
        const { data: itemData, error: itemFetchError } = await supabase
          .from('on_demand_assignment_items')
          .select('loaded_quantity, sold_quantity, returned_quantity')
          .eq('id', itemId)
          .single()

        if (itemFetchError || !itemData) {
          errors.push(`Could not read item ${itemId}.`)
          continue
        }

        const itemRemaining =
          (itemData.loaded_quantity || 0) -
          (itemData.sold_quantity || 0) -
          (itemData.returned_quantity || 0)

        const toTransferFromThisItem = Math.min(remainingToTransfer, itemRemaining)

        if (toTransferFromThisItem <= 0) continue

        const { data: result, error: rpcError } = await supabase.rpc(
          'transfer_on_demand_inventory',
          {
            p_from_assignment_item_id: itemId,
            p_to_sales_rep_id: selectedRep.id,
            p_transfer_quantity: toTransferFromThisItem,
            p_transferred_by: user.id,
            p_notes: notes.trim() || null,
          }
        )

        if (rpcError) {
          errors.push(rpcError.message)
          continue
        }

        if (result && !result.success) {
          errors.push(result.error || 'Transfer failed for one item.')
          continue
        }

        remainingToTransfer -= toTransferFromThisItem
      }

      if (errors.length > 0) {
        setError(`Transfer encountered issues:\n${errors.join('\n')}`)
        setTransferring(false)
        return
      }

      setSuccess(true)
      setTimeout(() => {
        onTransferComplete()
      }, 1400)
    } catch (err: any) {
      setError(err?.message || 'Transfer failed. Please try again.')
      setTransferring(false)
    }
  }

  const quantityValue = transferQuantity === '' ? '' : Number(transferQuantity)
  const isQuantityValid =
    quantityValue !== '' &&
    Number(quantityValue) > 0 &&
    Number(quantityValue) <= product.remaining_quantity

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
        <div
          className="flex items-center justify-between px-6 py-5 border-b border-gray-100"
          style={{ background: 'linear-gradient(135deg, #1a2e4a 0%, #1e3a5f 100%)' }}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-white bg-opacity-20 rounded-xl flex items-center justify-center">
              <ArrowRightLeft className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-white font-semibold text-base leading-tight">Transfer Inventory</h2>
              <p className="text-blue-200 text-xs mt-0.5">Move stock to another sales rep</p>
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
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mb-4">
                <CheckCircle className="w-7 h-7 text-green-600" />
              </div>
              <h3 className="text-gray-900 font-semibold text-base mb-1">Transfer Successful</h3>
              <p className="text-gray-500 text-sm">
                <span className="font-semibold text-gray-700">{transferQuantity} {WEIGHT_UNIT}</span> of{' '}
                <span className="font-semibold text-gray-700">{product.name}</span> has been transferred to{' '}
                <span className="font-semibold text-gray-700">{selectedRep?.username}</span>.
              </p>
            </div>
          ) : (
            <>
              {/* Product Summary Card */}
              <div className="bg-gray-50 rounded-xl border border-gray-200 px-4 py-3 mb-5">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Product Details</p>
                <div className="flex items-start gap-3 mb-3">
                  <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
                    <Package className="w-4 h-4 text-blue-600" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-gray-900">{product.name}</p>
                    {product.category_name && (
                      <p className="text-xs text-gray-500">{product.category_name}</p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-200">
                    <span className="text-gray-500">Loaded</span>
                    <span className="font-medium text-gray-800">{product.loaded_quantity} {WEIGHT_UNIT}</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-200">
                    <span className="text-gray-500">Sold</span>
                    <span className="font-medium text-gray-800">{product.sold_quantity} {WEIGHT_UNIT}</span>
                  </div>
                  <div className="col-span-2 flex justify-between items-center py-1.5 bg-green-50 rounded-lg px-2 mt-1">
                    <span className="text-sm font-semibold text-gray-700">Available to Transfer</span>
                    <span className="text-sm font-bold text-green-700">{product.remaining_quantity} {WEIGHT_UNIT}</span>
                  </div>
                </div>
              </div>

              {/* Transfer Quantity */}
              <div className="mb-4">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Quantity to Transfer ({WEIGHT_UNIT}) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max={product.remaining_quantity}
                  value={transferQuantity}
                  onChange={(e) => {
                    setTransferQuantity(e.target.value === '' ? '' : parseFloat(e.target.value))
                    setError(null)
                  }}
                  placeholder={`Max: ${product.remaining_quantity} ${WEIGHT_UNIT}`}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-blue-400 placeholder-gray-400"
                />
                <p className="mt-1 text-xs text-gray-400">
                  Maximum transferable: <span className="font-semibold text-gray-600">{product.remaining_quantity} {WEIGHT_UNIT}</span>
                </p>
              </div>

              {/* Select Receiving Sales Rep */}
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

                    {dropdownOpen && (
                      <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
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
                  placeholder="Reason for transfer, e.g. area reassignment, rep unavailable..."
                  rows={3}
                  maxLength={300}
                  className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-blue-400 placeholder-gray-400 text-gray-700"
                />
                <p className="text-right text-xs text-gray-400 mt-1">{notes.length}/300</p>
              </div>

              {/* Warning note */}
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-2">
                <p className="text-xs text-amber-800">
                  <strong>Note:</strong> The transferred quantity will be removed from your inventory and added to the selected rep's inventory immediately. This action cannot be undone.
                </p>
              </div>

              {/* Error message */}
              {error && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg mt-3">
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-red-700 whitespace-pre-line">{error}</p>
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
              disabled={!selectedRep || !isQuantityValid || transferring || loadingReps}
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
                  Confirm Transfer
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default TransferOnDemandInventoryModal