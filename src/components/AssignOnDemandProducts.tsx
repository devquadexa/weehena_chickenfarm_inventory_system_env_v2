import React, { useState, useEffect } from 'react'
import { Plus, Save, Trash2, X, Calendar, User, Package, Car, ChevronDown, ChevronRight, CreditCard as Edit, ChevronLeft, CheckCircle2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { formatDate } from '../utils/formatters'

interface Product {
  id: string
  name: string
  quantity: number
  price_cash?: number
  price_credit?: number
  price_dealer_cash?: number
  price_dealer_credit?: number
  price_hotel_non_vat?: number
  price_hotel_vat?: number
  price_farm_shop?: number
  price_key_outlet?: number
  categories?: {
    category_name: string
  }
}

interface UserType {
  id: string
  username: string
  role: string
}

interface AssignmentItem {
  id: string
  on_demand_assignment_id: string
  product_id: string
  assigned_quantity: number
  sold_quantity: number
  returned_quantity: number
  loaded_quantity?: number | null
  loaded_by?: string | null
  loaded_at?: string | null
  inventory_reduced?: boolean
  bag_count?: number | null
  bag_count_updated_by?: string | null
  bag_count_updated_at?: string | null
  products?: Product
}

interface OnDemandAssignment {
  id: string
  sales_rep_id: string
  assigned_by: string
  assignment_date: string
  notes: string
  status: 'active' | 'completed' | 'cancelled'
  vehicle_number: string
  assignment_type: 'admin_assigned' | 'sales_rep_requested'
  sales_rep?: UserType
  assigned_by_user?: UserType
  assignment_items?: AssignmentItem[]
  created_at?: string
}

interface ProductAssignment {
  id: string
  product_id: string
  product_name: string
  assigned_quantity: number
  available_stock: number
  assignment_item_id?: string
  sold_quantity?: number
  returned_quantity?: number
  loaded_quantity?: number | null
  inventory_reduced?: boolean
}

export const AssignOnDemandProducts: React.FC = () => {
  const { user } = useAuth()
  const [salesReps, setSalesReps] = useState<UserType[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [assignments, setAssignments] = useState<OnDemandAssignment[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [isEditMode, setIsEditMode] = useState(false)
  const [editingAssignmentId, setEditingAssignmentId] = useState<string | null>(null)
  const [originalAssignmentItems, setOriginalAssignmentItems] = useState<AssignmentItem[]>([])
  const [filterSalesRepId, setFilterSalesRepId] = useState('')
  const [filterVehicleNumber, setFilterVehicleNumber] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all')
  const [filterStartDate, setFilterStartDate] = useState('')
  const [filterEndDate, setFilterEndDate] = useState('')
  const [formData, setFormData] = useState({
    sales_rep_id: '',
    assignment_date: new Date().toISOString().split('T')[0],
    notes: '',
    vehicle_number: ''
  })
  const [productAssignments, setProductAssignments] = useState<ProductAssignment[]>([])
  const [saving, setSaving] = useState(false)
  const [expandedAssignmentId, setExpandedAssignmentId] = useState<string | null>(null)
  const [isAssignmentsFromCache, setIsAssignmentsFromCache] = useState(false)
  const [showLoadedQuantitiesModal, setShowLoadedQuantitiesModal] = useState(false)
  const [selectedAssignmentForLoading, setSelectedAssignmentForLoading] = useState<OnDemandAssignment | null>(null)
  const [loadedQuantities, setLoadedQuantities] = useState<{ [itemId: string]: number }>({})
  const [bagCounts, setBagCounts] = useState<{ [itemId: string]: number | string }>({})
  const [loadingInProgress, setLoadingInProgress] = useState(false)
  const [selectedOnDemandItemIndex, setSelectedOnDemandItemIndex] = useState(0)
  const [onDemandCompletionStatus, setOnDemandCompletionStatus] = useState<{
    completed: number
    total: number
    isComplete: boolean
  }>({ completed: 0, total: 0, isComplete: false })

  // Use a fallback weight unit
  const WEIGHT_UNIT = 'kg'

  useEffect(() => {
    fetchSalesReps()
    fetchProducts()
    fetchAssignments()
  }, [filterSalesRepId, filterVehicleNumber, statusFilter, filterStartDate, filterEndDate])

  useEffect(() => {
    if (selectedAssignmentForLoading?.assignment_items) {
      const total = selectedAssignmentForLoading.assignment_items.length
      const completed = selectedAssignmentForLoading.assignment_items.filter(item => {
        const loaded = loadedQuantities[item.id] !== undefined ? loadedQuantities[item.id] : item.loaded_quantity
        const bags = bagCounts[item.id] !== undefined ? bagCounts[item.id] : item.bag_count
        return loaded !== null && loaded !== undefined && loaded > 0 && bags !== null && bags !== undefined && bags !== '' && bags > 0
      }).length
      
      setOnDemandCompletionStatus({
        completed,
        total,
        isComplete: completed === total && total > 0
      })
    }
  }, [loadedQuantities, bagCounts, selectedAssignmentForLoading])

  const fetchSalesReps = async () => {
    try {
      const cacheKey = 'assign_on_demand_sales_reps'
      if (!navigator.onLine) {
        const cachedData = localStorage.getItem(cacheKey)
        if (cachedData) {
          setSalesReps(JSON.parse(cachedData))
          return
        }
      }

      const { data, error } = await supabase
        .from('users')
        .select('id, username, role')
        .eq('role', 'Sales Rep')
        .order('username')

      if (error) throw error

      localStorage.setItem(cacheKey, JSON.stringify(data))
      setSalesReps(data || [])
    } catch (error) {
      console.error('Error fetching sales reps:', error)
      const cachedData = localStorage.getItem(cacheKey)
      if (cachedData) {
        setSalesReps(JSON.parse(cachedData))
      } else {
        setSalesReps([])
      }
    }
  }

  const fetchProducts = async () => {
    try {
      const cacheKey = 'assign_on_demand_products'
      if (!navigator.onLine) {
        const cachedData = localStorage.getItem(cacheKey)
        if (cachedData) {
          setProducts(JSON.parse(cachedData))
          return
        }
      }

      const { data, error } = await supabase
        .from('products')
        .select(`
          id, 
          name, 
          quantity,
          price_cash,
          price_credit,
          price_dealer_cash,
          price_dealer_credit,
          price_hotel_non_vat,
          price_hotel_vat,
          price_farm_shop,
          price_key_outlet,
          categories (
            category_name
          )
        `)
        .gt('quantity', 0)
        .order('name')

      if (error) throw error

      localStorage.setItem(cacheKey, JSON.stringify(data))
      setProducts(data || [])
    } catch (error) {
      console.error('Error fetching products:', error)
      const cachedData = localStorage.getItem(cacheKey)
      if (cachedData) {
        setProducts(JSON.parse(cachedData))
      } else {
        setProducts([])
      }
    }
  }

  const fetchAssignments = async () => {
    try {
      setIsAssignmentsFromCache(false)
      const cacheKey = `on_demand_assignments_${filterSalesRepId}_${filterVehicleNumber}_${statusFilter}_${filterStartDate}_${filterEndDate}`
      if (!navigator.onLine) {
        const cachedData = localStorage.getItem(cacheKey)
        if (cachedData) {
          setAssignments(JSON.parse(cachedData))
          setIsAssignmentsFromCache(true)
          setLoading(false)
          return
        }
      }

      let query = supabase
        .from('on_demand_assignments')
        .select(`
          id, 
          sales_rep_id, 
          assigned_by, 
          assignment_date, 
          notes, 
          status, 
          vehicle_number, 
          assignment_type,
          created_at,
          sales_rep:users!on_demand_assignments_sales_rep_id_fkey (
            id,
            username,
            role
          ),
          assigned_by_user:users!on_demand_assignments_assigned_by_fkey (
            id,
            username,
            role
          ),
          assignment_items:on_demand_assignment_items (
            id, 
            on_demand_assignment_id, 
            product_id, 
            assigned_quantity,
            loaded_quantity,
            loaded_by,
            loaded_at,
            inventory_reduced,
            bag_count,  
            bag_count_updated_by,  
            bag_count_updated_at,  
            sold_quantity, 
            returned_quantity, 
            products (
              id,
              name,
              quantity,
              categories (
                category_name
              )
            )
          )
        `)

      // Apply filters
      if (filterSalesRepId) {
        query = query.eq('sales_rep_id', filterSalesRepId)
      }
      
      if (filterVehicleNumber) {
        query = query.ilike('vehicle_number', `%${filterVehicleNumber}%`)
      }
      
      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter)
      }
      
      if (filterStartDate) {
        query = query.gte('assignment_date', filterStartDate)
      }
      
      if (filterEndDate) {
        query = query.lte('assignment_date', filterEndDate)
      }

      query = query.order('created_at', { ascending: false })

      const { data, error } = await query

      if (error) throw error

      localStorage.setItem(cacheKey, JSON.stringify(data))
      setAssignments(data || [])
    } catch (error) {
      console.error('Error fetching assignments:', error)
      const cacheKey = `on_demand_assignments_${filterSalesRepId}_${filterVehicleNumber}_${statusFilter}_${filterStartDate}_${filterEndDate}`
      const cachedData = localStorage.getItem(cacheKey)
      if (cachedData) {
        setAssignments(JSON.parse(cachedData))
        setIsAssignmentsFromCache(true)
      } else {
        setAssignments([])
      }
    } finally {
      setLoading(false)
    }
  }

  const addProductAssignment = () => {
    setProductAssignments([
      ...productAssignments,
      {
        id: `temp-${Date.now()}`,
        product_id: '',
        product_name: '',
        assigned_quantity: 0,
        available_stock: 0,
        sold_quantity: 0,
        returned_quantity: 0,
        loaded_quantity: null,
        inventory_reduced: false
      }
    ])
  }

  const updateProductAssignment = (id: string, field: keyof ProductAssignment, value: any) => {
    setProductAssignments(productAssignments.map(item => {
      if (item.id === id) {
        if (field === 'product_id') {
          const selectedProduct = products.find(p => p.id === value)
          return {
            ...item,
            product_id: value,
            product_name: selectedProduct?.name || '',
            available_stock: selectedProduct?.quantity || 0
          }
        }
        return { ...item, [field]: value }
      }
      return item
    }))
  }

  const removeProductAssignment = (id: string) => {
    const itemToRemove = productAssignments.find(item => item.id === id)
    
    // In edit mode, check if item has sales
    if (isEditMode && itemToRemove?.assignment_item_id) {
      if ((itemToRemove.sold_quantity || 0) > 0 || (itemToRemove.returned_quantity || 0) > 0) {
        alert(`Cannot remove ${itemToRemove.product_name} - it has recorded sales`)
        return
      }
    }
    
    setProductAssignments(productAssignments.filter(item => item.id !== id))
  }

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!formData.sales_rep_id) {
      alert('Please select a sales rep')
      return
    }

    if (productAssignments.length === 0) {
      alert('Please add at least one product')
      return
    }

    const validAssignments = productAssignments.filter(item => 
      item.product_id && item.assigned_quantity > 0
    )

    if (validAssignments.length === 0) {
      alert('Please add valid product assignments')
      return
    }

    // Check if assigned quantities don't exceed available stock
    for (const assignment of validAssignments) {
      if (assignment.assigned_quantity > assignment.available_stock) {
        alert(`Cannot assign ${assignment.assigned_quantity} of ${assignment.product_name}. Only ${assignment.available_stock} available.`)
        return
      }
    }

    setSaving(true)
    try {
      // Create assignment
      const { data: assignmentData, error: assignmentError } = await supabase
        .from('on_demand_assignments')
        .insert([{
          sales_rep_id: formData.sales_rep_id,
          assigned_by: user?.id,
          assignment_date: formData.assignment_date,
          notes: formData.notes,
          vehicle_number: formData.vehicle_number.trim() || null,
          assignment_type: 'admin_assigned',
          status: 'active'
        }])
        .select()
        .single()

      if (assignmentError) throw assignmentError

      // Create assignment items
      const assignmentItems = validAssignments.map(item => ({
        on_demand_assignment_id: assignmentData.id,
        product_id: item.product_id,
        assigned_quantity: item.assigned_quantity,
        sold_quantity: 0,
        returned_quantity: 0
      }))

      const { error: itemsError } = await supabase
        .from('on_demand_assignment_items')
        .insert(assignmentItems)

      if (itemsError) throw itemsError

      alert('Assignment created successfully!')
      handleCloseModal()
      fetchAssignments()
      fetchProducts()
    } catch (error) {
      console.error('Error creating assignment:', error)
      alert('Failed to create assignment. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleOpenEditModal = async (assignment: OnDemandAssignment) => {
    try {
      // Fetch full assignment details with items
      const { data: assignmentData, error: assignmentError } = await supabase
        .from('on_demand_assignments')
        .select(`
          *,
          assignment_items:on_demand_assignment_items(
            id,
            product_id,
            assigned_quantity,
            sold_quantity,
            returned_quantity,
            loaded_quantity,
            loaded_by,
            loaded_at,
            inventory_reduced,
            bag_count,  
            bag_count_updated_by,  
            bag_count_updated_at,  
            products(
              id,
              name,
              quantity
            )
          )
        `)
        .eq('id', assignment.id)
        .single()

      if (assignmentError) throw assignmentError

      // Check if any products have been sold
      const hasSales = assignmentData.assignment_items?.some(
        (item: any) => item.sold_quantity > 0 || item.returned_quantity > 0
      )

      if (hasSales) {
        if (!confirm(
          'Warning: This assignment has sales recorded. Editing may affect inventory accuracy. Continue?'
        )) {
          return
        }
      }

      // Populate form data
      setFormData({
        sales_rep_id: assignmentData.sales_rep_id,
        assignment_date: assignmentData.assignment_date,
        notes: assignmentData.notes || '',
        vehicle_number: assignmentData.vehicle_number || ''
      })

      // Convert assignment items to product assignments format
      const productAssignmentsData: ProductAssignment[] = assignmentData.assignment_items?.map((item: any) => ({
        id: item.id,
        assignment_item_id: item.id,
        product_id: item.product_id,
        product_name: item.products?.name || '',
        assigned_quantity: item.assigned_quantity,
        available_stock: item.products?.quantity || 0,
        sold_quantity: item.sold_quantity,
        returned_quantity: item.returned_quantity,
        loaded_quantity: item.loaded_quantity,
        inventory_reduced: item.inventory_reduced
      })) || []

      setProductAssignments(productAssignmentsData)
      setOriginalAssignmentItems(assignmentData.assignment_items || [])
      setIsEditMode(true)
      setEditingAssignmentId(assignment.id)
      setShowModal(true)

    } catch (error) {
      console.error('Error loading assignment for edit:', error)
      alert('Failed to load assignment details. Please try again.')
    }
  }

  const handleUpdateAssignment = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!formData.sales_rep_id || !editingAssignmentId) {
      alert('Please select a sales rep')
      return
    }

    if (productAssignments.length === 0) {
      alert('Please add at least one product')
      return
    }

    const validAssignments = productAssignments.filter(item => 
      item.product_id && item.assigned_quantity > 0
    )

    if (validAssignments.length === 0) {
      alert('Please add valid product assignments')
      return
    }

    // Validate quantities don't go below sold/loaded amounts
    for (const assignment of validAssignments) {
      const soldQty = assignment.sold_quantity || 0
      const loadedQty = assignment.loaded_quantity || 0
      
      if (assignment.assigned_quantity < soldQty) {
        alert(`Cannot reduce ${assignment.product_name} below sold quantity (${soldQty} kg)`)
        return
      }
      
      if (loadedQty !== null && assignment.assigned_quantity < loadedQty) {
        alert(`Cannot reduce ${assignment.product_name} below loaded quantity (${loadedQty} kg)`)
        return
      }
    }

    // Check stock availability for increases
    for (const assignment of validAssignments) {
      const originalItem = originalAssignmentItems.find(
        item => item.product_id === assignment.product_id
      )
      const originalQty = originalItem?.assigned_quantity || 0
      const qtyIncrease = assignment.assigned_quantity - originalQty
      
      if (qtyIncrease > 0 && qtyIncrease > assignment.available_stock) {
        alert(`Cannot assign ${assignment.assigned_quantity} of ${assignment.product_name}. Only ${assignment.available_stock} additional available.`)
        return
      }
    }

    if (!confirm('Are you sure you want to update this assignment?')) {
      return
    }

    setSaving(true)

    try {
      // Update main assignment record
      const { error: updateError } = await supabase
        .from('on_demand_assignments')
        .update({
          sales_rep_id: formData.sales_rep_id,
          assignment_date: formData.assignment_date,
          vehicle_number: formData.vehicle_number,
          notes: formData.notes,
          updated_at: new Date().toISOString()
        })
        .eq('id', editingAssignmentId)

      if (updateError) throw updateError

      // Process deletions - items that existed but are now removed
      const deletedItems = originalAssignmentItems.filter(
        originalItem => !validAssignments.find(
          newItem => newItem.assignment_item_id === originalItem.id
        )
      )

      for (const deletedItem of deletedItems) {
        // Check if item has sales - cannot delete
        if (deletedItem.sold_quantity > 0 || deletedItem.returned_quantity > 0) {
          throw new Error(`Cannot remove ${deletedItem.products?.name} - it has recorded sales`)
        }

        // Restore inventory if it was reduced
        if (deletedItem.inventory_reduced && deletedItem.products) {
          const unsoldQty = deletedItem.assigned_quantity - deletedItem.sold_quantity - deletedItem.returned_quantity
          
          const { error: inventoryError } = await supabase
            .from('products')
            .update({
              quantity: deletedItem.products.quantity + unsoldQty
            })
            .eq('id', deletedItem.product_id)

          if (inventoryError) throw inventoryError
        }

        // Delete the assignment item
        const { error: deleteError } = await supabase
          .from('on_demand_assignment_items')
          .delete()
          .eq('id', deletedItem.id)

        if (deleteError) throw deleteError
      }

      // Process updates and inserts
      for (const assignment of validAssignments) {
        const originalItem = originalAssignmentItems.find(
          item => item.id === assignment.assignment_item_id
        )

        if (originalItem) {
          // Update existing item
          const qtyDifference = assignment.assigned_quantity - originalItem.assigned_quantity

          if (qtyDifference !== 0) {
            // Update assignment item
            const { error: itemUpdateError } = await supabase
              .from('on_demand_assignment_items')
              .update({
                assigned_quantity: assignment.assigned_quantity
              })
              .eq('id', originalItem.id)

            if (itemUpdateError) throw itemUpdateError

            // Adjust inventory
            if (originalItem.inventory_reduced) {
              const product = products.find(p => p.id === assignment.product_id)
              if (product) {
                const newInventory = product.quantity - qtyDifference
                
                const { error: inventoryError } = await supabase
                  .from('products')
                  .update({ quantity: newInventory })
                  .eq('id', assignment.product_id)

                if (inventoryError) throw inventoryError
              }
            }
          }
        } else {
          // Insert new item
          const { error: insertError } = await supabase
            .from('on_demand_assignment_items')
            .insert({
              on_demand_assignment_id: editingAssignmentId,
              product_id: assignment.product_id,
              assigned_quantity: assignment.assigned_quantity,
              sold_quantity: 0,
              returned_quantity: 0,
              inventory_reduced: false
            })

          if (insertError) throw insertError
        }
      }

      alert('Assignment updated successfully!')
      handleCloseModal()
      fetchAssignments()
      fetchProducts()

    } catch (error) {
      console.error('Error updating assignment:', error)
      alert(`Failed to update assignment: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setSaving(false)
    }
  }

  const handleCloseModal = () => {
    setShowModal(false)
    setIsEditMode(false)
    setEditingAssignmentId(null)
    setOriginalAssignmentItems([])
    setFormData({
      sales_rep_id: '',
      assignment_date: new Date().toISOString().split('T')[0],
      notes: '',
      vehicle_number: ''
    })
    setProductAssignments([])
  }

  const handleCancelAssignment = async (assignmentId: string) => {
    if (!confirm('Are you sure you want to cancel this assignment? This will return all unsold products to inventory.')) {
      return
    }

    try {
      // Get assignment items to return quantities to inventory
      const { data: items, error: itemsError } = await supabase
        .from('on_demand_assignment_items')
        .select('*, products(*)')
        .eq('on_demand_assignment_id', assignmentId)

      if (itemsError) throw itemsError

      // Return unsold quantities to inventory
      for (const item of items || []) {
        const unsoldQuantity = item.assigned_quantity - item.sold_quantity - item.returned_quantity
        if (unsoldQuantity > 0 && item.products) {
          const { error: updateError } = await supabase
            .from('products')
            .update({ 
              quantity: item.products.quantity + unsoldQuantity 
            })
            .eq('id', item.product_id)

          if (updateError) throw updateError
        }
      }

      // Update assignment status
      const { error: statusError } = await supabase
        .from('on_demand_assignments')
        .update({ status: 'cancelled' })
        .eq('id', assignmentId)

      if (statusError) throw statusError

      alert('Assignment cancelled successfully!')
      fetchAssignments()
      fetchProducts()
    } catch (error) {
      console.error('Error cancelling assignment:', error)
      alert('Failed to cancel assignment. Please try again.')
    }
  }

  const getProductStatus = (item: AssignmentItem) => {
    const loaded = loadedQuantities[item.id] !== undefined ? loadedQuantities[item.id] : item.loaded_quantity
    const bags = bagCounts[item.id] !== undefined ? bagCounts[item.id] : item.bag_count
    
    if ((loaded !== null && loaded !== undefined && loaded > 0) && (bags !== null && bags !== undefined && bags !== '' && bags > 0)) {
      return 'complete'
    } else if ((loaded !== null && loaded !== undefined && loaded > 0) || (bags !== null && bags !== undefined && bags !== '' && bags > 0)) {
      return 'partial'
    } else {
      return 'empty'
    }
  }

  const handleOpenLoadedQuantitiesModal = (assignment: OnDemandAssignment) => {
    setSelectedAssignmentForLoading(assignment)
    
    // Initialize loaded quantities with current values or assigned quantities
    const initialLoaded: { [itemId: string]: number } = {}
    const initialBagCounts: { [itemId: string]: number | string } = {}
    assignment.assignment_items?.forEach(item => {
      initialLoaded[item.id] = item.loaded_quantity ?? item.assigned_quantity
      initialBagCounts[item.id] = item.bag_count !== null && item.bag_count !== undefined ? item.bag_count : ''
    })
    setLoadedQuantities(initialLoaded)
    setBagCounts(initialBagCounts)
    setSelectedOnDemandItemIndex(0)
    setShowLoadedQuantitiesModal(true)
  }

  const handleSaveLoadedQuantities = async () => {
    if (!selectedAssignmentForLoading || !user) return

    const itemsToUpdate = selectedAssignmentForLoading.assignment_items || []
    
    if (itemsToUpdate.length === 0) {
      alert('No items to update')
      return
    }

    // Validate bag counts
    for (const item of itemsToUpdate) {
      const bagCount = bagCounts[item.id] ?? 0
      if (bagCount !== '' && bagCount !== null && bagCount !== undefined && bagCount <= 0) {
        alert(`Invalid bag count for ${item.products?.name}. Must be a positive number.`)
        return
      }
    }

    if (!confirm(`Are you sure you want to set these loaded quantities? This will adjust the inventory accordingly.`)) {
      return
    }

    setLoadingInProgress(true)
    const errors: string[] = []
    let successCount = 0

    try {
      for (const item of itemsToUpdate) {
        const loadedQty = loadedQuantities[item.id] ?? 0
        const bagCount = bagCounts[item.id] ?? 0
        
        // Skip if loaded quantity hasn't changed and is already set
        if (item.loaded_quantity !== null && item.loaded_quantity !== undefined && loadedQty === item.loaded_quantity) {
          successCount++
          continue
        }

        const { data, error } = await supabase.rpc('set_on_demand_loaded_quantities', {
          p_assignment_item_id: item.id,
          p_loaded_quantity: loadedQty,
          p_loaded_by: user.id,
          p_bag_count: (bagCount !== '' && bagCount > 0) ? Number(bagCount) : null
        })

        if (error) {
          errors.push(`${item.products?.name}: ${error.message}`)
        } else if (data && !data.success) {
          errors.push(`${item.products?.name}: ${data.error}`)
        } else {
          successCount++
        }
      }

      if (errors.length > 0) {
        alert(`Loaded quantities updated with some errors:\n\nSuccessful: ${successCount}\nFailed: ${errors.length}\n\nErrors:\n${errors.join('\n')}`)
      } else {
        alert(`Successfully set loaded quantities for all ${successCount} products!`)
      }

      // Close modal and refresh
      setShowLoadedQuantitiesModal(false)
      setSelectedAssignmentForLoading(null)
      setLoadedQuantities({})
      setBagCounts({})
      fetchAssignments()
      fetchProducts()
    } catch (err: any) {
      console.error('Error setting loaded quantities:', err)
      alert(`Failed to set loaded quantities: ${err.message}`)
    } finally {
      setLoadingInProgress(false)
    }
  }

  const toggleAssignmentExpansion = (assignmentId: string) => {
    setExpandedAssignmentId(expandedAssignmentId === assignmentId ? null : assignmentId)
  }

  const getTotalAssignedQuantity = (assignment: OnDemandAssignment) => {
    return assignment.assignment_items?.reduce((total, item) => total + item.assigned_quantity, 0) || 0
  }

  const getTotalSoldQuantity = (assignment: OnDemandAssignment) => {
    return assignment.assignment_items?.reduce((total, item) => total + item.sold_quantity, 0) || 0
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-green-100 text-green-800'
      case 'completed':
        return 'bg-blue-100 text-blue-800'
      case 'cancelled':
        return 'bg-red-100 text-red-800'
      default:
        return 'bg-gray-100 text-gray-800'
    }
  }

  const getConsolidatedAssignmentItems = (assignment: OnDemandAssignment) => {
    if (!assignment.assignment_items || assignment.assignment_items.length === 0) {
      return [];
    }

    // Group items by product_id
    const grouped = assignment.assignment_items.reduce((acc, item) => {
      const productId = item.product_id;
      if (!acc[productId]) {
        acc[productId] = {
          product_id: productId,
          product_name: item.products?.name || 'Unknown Product',
          category_name: item.products?.categories?.category_name || 'Uncategorized',
          assigned_quantity: 0,
          loaded_quantity: 0,
          sold_quantity: 0,
          returned_quantity: 0,
          bag_count: 0,
          assignment_item_ids: [] as string[],
        };
      }
      acc[productId].assigned_quantity += item.assigned_quantity;
      acc[productId].loaded_quantity += item.loaded_quantity ?? item.assigned_quantity;
      acc[productId].sold_quantity += item.sold_quantity;
      acc[productId].returned_quantity += item.returned_quantity;
      acc[productId].bag_count += item.bag_count ?? 0;
      acc[productId].assignment_item_ids.push(item.id);
      return acc;
    }, {} as Record<string, any>);

    return Object.values(grouped);
  };

  const getLoadingProgress = (assignment: OnDemandAssignment) => {
    if (!assignment.assignment_items || assignment.assignment_items.length === 0) {
      return { completed: 0, total: 0, text: '0/0' }
    }
    
    const total = assignment.assignment_items.length
    const completed = assignment.assignment_items.filter(item => 
      item.loaded_quantity !== null && item.loaded_quantity !== undefined && item.loaded_quantity > 0 &&
      item.bag_count !== null && item.bag_count !== undefined && item.bag_count > 0
    ).length
    
    return {
      completed,
      total,
      text: `${completed}/${total}`
    }
  }

  if (!user?.role || !['Super Admin', 'Admin', 'Security Guard', 'Order Manager'].includes(user.role)) {
    return (
      <div className="p-6">
        <div className="text-center py-12">
          <Package className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-gray-900 mb-2">Access Denied</h2>
          <p className="text-gray-600">You do not have permission to access this page.</p>
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading assignments...</div>
      </div>
    )
  }

  return (
    <div className="p-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <h1 className="text-2xl font-bold text-gray-900">Assign On Demand Products</h1>
        {['Super Admin', 'Admin'].includes(user?.role) && user?.role !== 'Order Manager' && (
          <button
            onClick={() => setShowModal(true)}
            className="flex items-center px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
          >
            <Plus className="w-4 h-4 mr-2" />
            New Assignment
          </button>
        )}
      </div>

      {/* Cache Indicator */}
      {isAssignmentsFromCache && (
        <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
          <div className="text-sm text-yellow-800">
            <strong>Offline Mode:</strong> Showing cached data. Some information may not be up to date.
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-lg shadow p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          {/* Sales Rep Filter */}
          <div className="relative">
            <User className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
            <select
              value={filterSalesRepId}
              onChange={(e) => setFilterSalesRepId(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
            >
              <option value="">All Sales Reps</option>
              {salesReps.map((rep) => (
                <option key={rep.id} value={rep.id}>
                  {rep.username}
                </option>
              ))}
            </select>
          </div>

          {/* Vehicle Number Filter */}
          <div className="relative">
            <Car className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="text"
              placeholder="Vehicle number..."
              value={filterVehicleNumber}
              onChange={(e) => setFilterVehicleNumber(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
            />
          </div>

          {/* Status Filter */}
          <div className="relative">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'completed' | 'cancelled')}
              className="w-full pl-4 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {/* Start Date Filter */}
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="date"
              value={filterStartDate}
              onChange={(e) => setFilterStartDate(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              placeholder="Start date"
            />
          </div>

          {/* End Date Filter */}
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="date"
              value={filterEndDate}
              onChange={(e) => setFilterEndDate(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              placeholder="End date"
            />
          </div>
        </div>
      </div>

      {/* Assignments List */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        {/* Mobile Card Layout */}
        <div className="block md:hidden">
          {assignments.length === 0 ? (
            <div className="text-center py-12">
              <Package className="w-16 h-16 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-600">No assignments found</p>
            </div>
          ) : (
            <div className="space-y-3">
              {assignments.map((assignment) => (
                <div key={assignment.id} className="bg-white border border-gray-200 rounded-lg p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center flex-1 min-w-0">
                      <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0">
                        <User className="w-5 h-5 text-blue-600" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-base font-semibold text-gray-900 truncate">
                          {assignment.sales_rep?.username}
                        </h3>
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${getStatusColor(assignment.status)}`}>
                            {assignment.status}
                          </span>
                          {assignment.assignment_type === 'sales_rep_requested' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
                              Self-Requested
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2 ml-3">
                      {/* Edit button for Admins */}
                      {assignment.status === 'active' && ['Super Admin', 'Admin'].includes(user?.role) && user?.role !== 'Order Manager' && (
                        <button
                          onClick={() => handleOpenEditModal(assignment)}
                          className="p-2.5 text-blue-600 bg-blue-100 rounded-full hover:bg-blue-200 touch-manipulation"
                          title="Edit Assignment"
                        >
                          <Edit className="w-5 h-5" />
                        </button>
                      )}
                      {assignment.status === 'active' && user?.role === 'Order Manager' && (
                        <button
                          onClick={() => toggleAssignmentExpansion(assignment.id)}
                          className="p-2.5 text-gray-600 bg-gray-100 rounded-full hover:bg-gray-200 touch-manipulation"
                          title="Toggle details"
                        >
                          {expandedAssignmentId === assignment.id ? (
                            <ChevronDown className="w-5 h-5" />
                          ) : (
                            <ChevronRight className="w-5 h-5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  
                  {/* Info rows - increased to text-sm */}
                  <div className="space-y-1.5 text-sm ml-13 mb-4">
                    <div className="flex items-start">
                      <span className="text-gray-500 font-medium w-20 flex-shrink-0">Date:</span>
                      <span className="text-gray-700 flex-1">{formatDate(assignment.assignment_date)}</span>
                    </div>
                    <div className="flex items-start">
                      <span className="text-gray-500 font-medium w-20 flex-shrink-0">Vehicle:</span>
                      <span className="text-gray-700 flex-1">{assignment.vehicle_number || 'N/A'}</span>
                    </div>
                    <div className="flex items-start">
                      <span className="text-gray-500 font-medium w-20 flex-shrink-0">Assigned:</span>
                      <span className="text-gray-700 flex-1">{getTotalAssignedQuantity(assignment)} {WEIGHT_UNIT}</span>
                    </div>
                    <div className="flex items-start">
                      <span className="text-gray-500 font-medium w-20 flex-shrink-0">Sold:</span>
                      <span className="text-gray-700 flex-1">{getTotalSoldQuantity(assignment)} {WEIGHT_UNIT}</span>
                    </div>
                  </div>

                  {/* Product status chips - only for Order Manager */}
                  {user?.role === 'Order Manager' && assignment.status === 'active' && assignment.assignment_items && (
                    <div className="mb-4">
                      <div className="text-xs font-medium text-gray-500 mb-2">Loading Status</div>
                      <div className="flex overflow-x-auto pb-2 gap-2 scrollbar-hide">
                        {assignment.assignment_items.map((item) => {
                          const status = getProductStatus(item)
                          let dotColor = 'bg-gray-300'
                          if (status === 'complete') dotColor = 'bg-green-500'
                          else if (status === 'partial') dotColor = 'bg-amber-500'
                          
                          return (
                            <div
                              key={item.id}
                              className="flex items-center bg-gray-100 rounded-full px-3 py-1.5 flex-shrink-0"
                            >
                              <span className="text-sm text-gray-700 max-w-[120px] truncate">
                                {item.products?.name}
                              </span>
                              <span className={`ml-2 w-2.5 h-2.5 rounded-full ${dotColor} flex-shrink-0`} />
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Full-width action button - only for Order Manager */}
                  {user?.role === 'Order Manager' && assignment.status === 'active' && (
                    <button
                      onClick={() => handleOpenLoadedQuantitiesModal(assignment)}
                      className="w-full flex items-center justify-center px-4 py-3 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors text-base font-medium"
                    >
                      <Package className="w-5 h-5 mr-2" />
                      Set Loaded Quantities
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Desktop Table Layout */}
        <div className="hidden md:block">
          {assignments.length === 0 ? (
            <div className="text-center py-12">
              <Package className="w-16 h-16 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-600">No assignments found</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-8">
                      
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Sales Rep
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Assignment Date
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Vehicle Number
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Total Assigned ({WEIGHT_UNIT})
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Total Sold ({WEIGHT_UNIT})
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Status
                    </th>
                    {/* Loading Progress column - only for Order Manager */}
                    {user?.role === 'Order Manager' && (
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Loading Progress
                      </th>
                    )}
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Assigned By
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {assignments.map((assignment, index) => {
                    const progress = getLoadingProgress(assignment)
                    const progressColor = progress.completed === progress.total && progress.total > 0
                      ? 'bg-green-100 text-green-800'
                      : progress.completed > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-gray-100 text-gray-600'
                    
                    return (
                      <React.Fragment key={assignment.id}>
                        <tr 
                          className={`${index % 2 === 0 ? 'bg-gray-50' : 'bg-white'} hover:bg-gray-100 cursor-pointer`}
                          onClick={() => toggleAssignmentExpansion(assignment.id)}
                        >
                          <td className="px-6 py-4 whitespace-nowrap">
                            <button className="text-gray-400 hover:text-gray-600">
                              {expandedAssignmentId === assignment.id ? (
                                <ChevronDown className="w-5 h-5" />
                              ) : (
                                <ChevronRight className="w-5 h-5" />
                              )}
                            </button>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex items-center">
                              <User className="w-8 h-8 text-blue-600 mr-3" />
                              <div className="text-sm font-medium text-gray-900">
                                {assignment.sales_rep?.username}
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {formatDate(assignment.assignment_date)}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {assignment.vehicle_number || '-'}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                              {getTotalAssignedQuantity(assignment)} {WEIGHT_UNIT}
                            </span>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                              {getTotalSoldQuantity(assignment)} {WEIGHT_UNIT}
                            </span>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusColor(assignment.status)}`}>
                                {assignment.status}
                              </span>
                              {assignment.assignment_type === 'sales_rep_requested' && (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                                  Self-Requested
                                </span>
                              )}
                            </div>
                          </td>
                          {/* Loading Progress cell - only for Order Manager */}
                          {user?.role === 'Order Manager' && (
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span className="text-sm text-gray-700">{progress.text}</span>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${progressColor}`}>
                                  {progress.completed === progress.total && progress.total > 0 ? 'Complete' : progress.completed > 0 ? 'Partial' : 'Not Started'}
                                </span>
                              </div>
                            </td>
                          )}
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                            {assignment.assigned_by_user?.username}
                            {assignment.assignment_type === 'sales_rep_requested' && (
                              <span className="text-xs text-gray-500 block">(Self)</span>
                            )}
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                            <div className="flex items-center space-x-2">
                              {/* Edit button for Admins */}
                              {assignment.status === 'active' && ['Super Admin', 'Admin'].includes(user?.role) && user?.role !== 'Order Manager' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenEditModal(assignment)
                                  }}
                                  className="p-2 text-blue-600 hover:text-blue-900 rounded-full hover:bg-blue-100"
                                  title="Edit Assignment"
                                >
                                  <Edit className="w-4 h-4" />
                                </button>
                              )}
                              {/* Set Loaded Quantities button for Order Manager - now a labeled button */}
                              {assignment.status === 'active' && user?.role === 'Order Manager' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenLoadedQuantitiesModal(assignment)
                                  }}
                                  className="flex items-center px-3 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors text-sm font-medium"
                                  title="Set Loaded Quantities"
                                >
                                  <Package className="w-4 h-4 mr-2" />
                                  Set Loaded Qty
                                </button>
                              )}
                              {/* Cancel button for Admins */}
                              {assignment.status === 'active' && ['Super Admin', 'Admin'].includes(user?.role) && user?.role !== 'Order Manager' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleCancelAssignment(assignment.id)
                                  }}
                                  className="p-2 text-red-600 hover:text-red-900 rounded-full hover:bg-red-100"
                                  title="Cancel Assignment"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        
                        {/* Expanded Details Row */}
                        {expandedAssignmentId === assignment.id && (
                          <tr>
                            <td colSpan={user?.role === 'Order Manager' ? 10 : 9} className="px-6 py-4 bg-gray-50">
                              <div className="space-y-4">
                                <h4 className="text-sm font-semibold text-gray-900 mb-3">Assignment Details</h4>
                                
                                {/* Assignment Info */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                                  <div className="bg-white p-3 rounded-lg border">
                                    <div className="text-xs text-gray-500 mb-1">Vehicle Number</div>
                                    <div className="text-sm font-medium text-gray-900">
                                      {assignment.vehicle_number || 'Not specified'}
                                    </div>
                                  </div>
                                  <div className="bg-white p-3 rounded-lg border">
                                    <div className="text-xs text-gray-500 mb-1">Assignment Date</div>
                                    <div className="text-sm font-medium text-gray-900">
                                      {formatDate(assignment.assignment_date)}
                                    </div>
                                  </div>
                                  <div className="bg-white p-3 rounded-lg border">
                                    <div className="text-xs text-gray-500 mb-1">Notes</div>
                                    <div className="text-sm font-medium text-gray-900">
                                      {assignment.notes || 'No notes'}
                                    </div>
                                  </div>
                                </div>

                                {/* Products Table */}
                                <div className="bg-white rounded-lg border overflow-hidden">
                                  <div className="px-4 py-3 bg-gray-100 border-b">
                                    <h5 className="text-sm font-medium text-gray-900">Assigned Products</h5>
                                  </div>
                                  <div className="overflow-x-auto">
                                    <table className="w-full">
                                      <thead className="bg-gray-50">
                                        <tr>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Product Name</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Category</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Assigned ({WEIGHT_UNIT})</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Loaded ({WEIGHT_UNIT})</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Sold ({WEIGHT_UNIT})</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Returned ({WEIGHT_UNIT})</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Remaining ({WEIGHT_UNIT})</th>
                                          <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Bags</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-200">
                                        {getConsolidatedAssignmentItems(assignment).map((item, itemIndex) => {
                                          const remaining = item.assigned_quantity - item.sold_quantity - item.returned_quantity;
                                          return (
                                            <tr key={item.product_id} className={`${itemIndex % 2 === 0 ? 'bg-gray-50' : 'bg-white'} hover:bg-gray-100`}>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <div className="flex items-center">
                                                  <Package className="w-4 h-4 text-blue-600 mr-2" />
                                                  {item.product_name}
                                                </div>
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                {item.category_name}
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                                                  {item.assigned_quantity}
                                                </span>
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                                                  item.loaded_quantity !== null && item.loaded_quantity !== undefined
                                                    ? 'bg-green-100 text-green-800'
                                                    : 'bg-gray-100 text-gray-600'
                                                }`}>
                                                  {item.loaded_quantity !== null && item.loaded_quantity !== undefined ? item.loaded_quantity : 'Not Set'}
                                                </span>
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
                                                  {item.sold_quantity}
                                                </span>
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-800">
                                                  {item.returned_quantity}
                                                </span>
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                                                  remaining > 0 ? 'bg-gray-100 text-gray-800' : 'bg-gray-50 text-gray-500'
                                                }`}>
                                                  {remaining}
                                                </span>
                                              </td>
                                              <td className="px-4 py-2 text-sm text-gray-900">
                                                <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-purple-100 text-purple-800">
                                                  {item.bag_count || 0}
                                                </span>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Assignment Modal - Only show for Super Admin and Admin, not Order Manager */}
      {showModal && user?.role !== 'Order Manager' && ['Super Admin', 'Admin'].includes(user?.role) && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold text-gray-900">
                  {isEditMode ? 'Edit Assignment' : 'Create New Assignment'}
                </h2>
                <button
                  onClick={handleCloseModal}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <form onSubmit={isEditMode ? handleUpdateAssignment : handleSaveAssignment} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Sales Rep *
                    </label>
                    <select
                      value={formData.sales_rep_id}
                      onChange={(e) => setFormData({ ...formData, sales_rep_id: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                      required
                    >
                      <option value="">Select Sales Rep</option>
                      {salesReps.map((rep) => (
                        <option key={rep.id} value={rep.id}>
                          {rep.username}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Assignment Date *
                    </label>
                    <input
                      type="date"
                      value={formData.assignment_date}
                      onChange={(e) => setFormData({ ...formData, assignment_date: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Vehicle Number
                  </label>
                  <input
                    type="text"
                    value={formData.vehicle_number}
                    onChange={(e) => setFormData({ ...formData, vehicle_number: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                    placeholder="Enter vehicle number (optional)"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Notes
                  </label>
                  <textarea
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                    rows={3}
                    placeholder="Optional notes about this assignment"
                  />
                </div>

                {/* Product Assignments */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-medium text-gray-900">Product Assignments</h3>
                    <button
                      type="button"
                      onClick={addProductAssignment}
                      className="flex items-center px-3 py-2 text-blue-600 bg-blue-100 rounded-lg hover:bg-blue-200 transition-colors"
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      Add Product
                    </button>
                  </div>

                  <div className="space-y-3">
                    {productAssignments.map((assignment) => (
                      <div key={assignment.id} className="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg">
                        {/* Add this indicator */}
                        {isEditMode && assignment.assignment_item_id && (assignment.sold_quantity || 0) > 0 && (
                          <div className="flex items-center text-xs text-amber-600">
                            <Package className="w-3 h-3 mr-1" />
                            Sold: {assignment.sold_quantity}
                          </div>
                        )}
                        <div className="flex-1">
                          <select
                            value={assignment.product_id}
                            onChange={(e) => updateProductAssignment(assignment.id, 'product_id', e.target.value)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                            required
                          >
                            <option value="">Select Product</option>
                            {products.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name} (Available: {product.quantity} {WEIGHT_UNIT})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="w-32">
                          <input
                            type="number"
                            step="0.1"
                            value={assignment.assigned_quantity}
                            onChange={(e) => updateProductAssignment(assignment.id, 'assigned_quantity', parseFloat(e.target.value) || 0)}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500"
                            placeholder="Quantity"
                            min={
                              isEditMode && assignment.assignment_item_id
                                ? Math.max(
                                    assignment.sold_quantity || 0,
                                    assignment.loaded_quantity || 0,
                                    0.1
                                  )
                                : 0.1
                            }
                            max={
                              isEditMode && assignment.assignment_item_id
                                ? assignment.assigned_quantity + assignment.available_stock
                                : assignment.available_stock
                            }
                            required
                          />
                          {isEditMode && assignment.assignment_item_id && (assignment.sold_quantity || 0) > 0 && (
                            <span className="text-xs text-gray-500">
                              Min: {assignment.sold_quantity} (sold)
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeProductAssignment(assignment.id)}
                          className="p-2 text-red-600 hover:text-red-800 rounded-full hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {productAssignments.length === 0 && (
                    <div className="text-center py-8 text-gray-500">
                      No products assigned. Click "Add Product" to start.
                    </div>
                  )}
                </div>

                <div className="flex space-x-3 pt-4">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="flex-1 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
                  >
                    <Save className="w-4 h-4 mr-2 inline" />
                    {saving ? 'Saving...' : (isEditMode ? 'Update Assignment' : 'Create Assignment')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Loaded Quantities Modal - Redesigned with product selector and entry panel */}
      {showLoadedQuantitiesModal && selectedAssignmentForLoading && user?.role === 'Order Manager' && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold text-gray-900">Set Loaded Quantities</h2>
                <button
                  onClick={() => {
                    setShowLoadedQuantitiesModal(false)
                    setSelectedAssignmentForLoading(null)
                    setLoadedQuantities({})
                    setBagCounts({})
                  }}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              {/* Assignment Info Summary - Kept as is */}
              <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="font-medium text-gray-700">Sales Rep:</span>
                    <span className="ml-2 text-gray-900">{selectedAssignmentForLoading.sales_rep?.username}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-700">Assignment Date:</span>
                    <span className="ml-2 text-gray-900">{formatDate(selectedAssignmentForLoading.assignment_date)}</span>
                  </div>
                  <div>
                    <span className="font-medium text-gray-700">Vehicle:</span>
                    <span className="ml-2 text-gray-900">{selectedAssignmentForLoading.vehicle_number || 'N/A'}</span>
                  </div>
                </div>
              </div>

              {/* Warning Box - More compact but kept */}
              <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
                <p className="text-sm text-yellow-800">
                  <strong>Important:</strong> Setting loaded quantities will adjust the master inventory. The sales rep will only see products with loaded quantities in their inventory.
                </p>
              </div>

              {/* Progress Ring */}
              <div className="flex items-center justify-center mb-6">
                <div className="relative w-20 h-20">
                  <svg className="w-20 h-20 transform -rotate-90">
                    <circle
                      cx="40"
                      cy="40"
                      r="36"
                      stroke="currentColor"
                      strokeWidth="4"
                      fill="none"
                      className="text-gray-200"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r="36"
                      stroke="currentColor"
                      strokeWidth="4"
                      fill="none"
                      strokeDasharray={`${2 * Math.PI * 36}`}
                      strokeDashoffset={`${2 * Math.PI * 36 * (1 - onDemandCompletionStatus.completed / (onDemandCompletionStatus.total || 1))}`}
                      className={onDemandCompletionStatus.isComplete ? 'text-green-500' : 'text-amber-500'}
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-lg font-semibold text-gray-700">
                      {onDemandCompletionStatus.completed}/{onDemandCompletionStatus.total}
                    </span>
                  </div>
                </div>
                <div className="ml-4">
                  <div className="text-sm font-medium text-gray-700">Loading Progress</div>
                  <div className={`text-sm ${onDemandCompletionStatus.isComplete ? 'text-green-600' : 'text-amber-600'}`}>
                    {onDemandCompletionStatus.isComplete ? 'All products complete' : `${onDemandCompletionStatus.completed} of ${onDemandCompletionStatus.total} products set`}
                  </div>
                </div>
              </div>

              {/* Product Selector Dropdown */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Product
                </label>
                <select
                  value={selectedOnDemandItemIndex}
                  onChange={(e) => setSelectedOnDemandItemIndex(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {selectedAssignmentForLoading.assignment_items?.map((item, idx) => {
                    const status = getProductStatus(item)
                    let statusText = ''
                    if (status === 'complete') statusText = 'Complete'
                    else if (status === 'partial') statusText = 'Partial'
                    else statusText = 'Not Set'
                    
                    return (
                      <option key={item.id} value={idx}>
                        {item.products?.name} - {statusText}
                      </option>
                    )
                  })}
                </select>
                
                {/* Selected Product Status Indicator */}
                {selectedAssignmentForLoading.assignment_items && 
                 selectedAssignmentForLoading.assignment_items.length > 0 && (
                  <div className="mt-2 flex items-center">
                    {(() => {
                      const currentItem = selectedAssignmentForLoading.assignment_items[selectedOnDemandItemIndex]
                      const status = getProductStatus(currentItem)
                      let dotColor = 'bg-gray-300'
                      let statusText = 'Not Set'
                      
                      if (status === 'complete') {
                        dotColor = 'bg-green-500'
                        statusText = 'Complete'
                      } else if (status === 'partial') {
                        dotColor = 'bg-amber-500'
                        statusText = 'Partial'
                      }
                      
                      return (
                        <>
                          <span className={`w-2.5 h-2.5 rounded-full ${dotColor} mr-2`} />
                          <span className="text-sm text-gray-600">
                            Selected product status: {statusText}
                          </span>
                        </>
                      )
                    })()}
                  </div>
                )}
              </div>
              {/* Active Product Entry Panel */}
              {selectedAssignmentForLoading.assignment_items && selectedAssignmentForLoading.assignment_items.length > 0 && (
                <div className="border rounded-lg p-6 bg-gray-50">
                  {(() => {
                    const currentItem = selectedAssignmentForLoading.assignment_items[selectedOnDemandItemIndex]
                    const currentLoaded = loadedQuantities[currentItem.id] !== undefined 
                      ? loadedQuantities[currentItem.id] 
                      : (currentItem.loaded_quantity ?? currentItem.assigned_quantity)
                    const currentBags = bagCounts[currentItem.id] !== undefined 
                      ? bagCounts[currentItem.id] 
                      : (currentItem.bag_count ?? 0)
                    
                    return (
                      <>
                        <div className="mb-4">
                          <h3 className="text-lg font-bold text-gray-900">{currentItem.products?.name}</h3>
                        </div>

                        <div className="grid grid-cols-2 gap-4 mb-4 text-sm">
                          <div>
                            <span className="text-gray-500">Assigned:</span>
                            <span className="ml-2 font-medium">{currentItem.assigned_quantity} {WEIGHT_UNIT}</span>
                          </div>
                          <div>
                            <span className="text-gray-500">Available in Stock:</span>
                            <span className="ml-2 font-medium">{currentItem.products?.quantity} {WEIGHT_UNIT}</span>
                          </div>
                        </div>

                        {/* Current Values Display */}
                        {(currentItem.loaded_quantity !== null || currentItem.bag_count !== null) && (
                          <div className="mb-4 p-2 bg-amber-50 border border-amber-200 rounded text-sm">
                            <span className="text-amber-700">
                              Current: {currentItem.loaded_quantity ? `${currentItem.loaded_quantity} ${WEIGHT_UNIT}` : 'No load'} 
                              {currentItem.bag_count ? `, ${currentItem.bag_count} bags` : ''}
                            </span>
                          </div>
                        )}

                        {/* Input Fields */}
                        <div className="space-y-4">
                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                              Loaded Quantity ({WEIGHT_UNIT})
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                step="0.1"
                                value={currentLoaded}
                                onChange={(e) => {
                                  const value = parseFloat(e.target.value) || 0
                                  setLoadedQuantities(prev => ({ ...prev, [currentItem.id]: value }))
                                }}
                                className="w-full px-4 py-3 text-lg border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                min="0"
                                max={currentItem.assigned_quantity}
                              />
                              <span className="absolute right-4 top-1/2 transform -translate-y-1/2 text-gray-500">
                                {WEIGHT_UNIT}
                              </span>
                            </div>
                          </div>

                          <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                              Number of Bags
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                step="1"
                                min="1"
                                value={currentBags === 0 ? '' : currentBags}
                                onChange={(e) => {
                                  const value = e.target.value.replace(/[^\d]/g, '')
                                  setBagCounts(prev => ({ ...prev, [currentItem.id]: value === '' ? '' : parseInt(value) || '' }))
                                }}
                                className="w-full px-4 py-3 text-lg border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                                placeholder="Enter number of bags"
                              />
                              <span className="absolute right-4 top-1/2 transform -translate-y-1/2 text-gray-500">
                                Bags
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Navigation Buttons */}
                        <div className="flex justify-between mt-6">
                          <button
                            type="button"
                            onClick={() => setSelectedOnDemandItemIndex(prev => Math.max(0, prev - 1))}
                            disabled={selectedOnDemandItemIndex === 0}
                            className="flex items-center px-4 py-2 text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <ChevronLeft className="w-5 h-5 mr-1" />
                            Previous
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedOnDemandItemIndex(prev => 
                              Math.min((selectedAssignmentForLoading.assignment_items?.length || 1) - 1, prev + 1)
                            )}
                            disabled={selectedOnDemandItemIndex === (selectedAssignmentForLoading.assignment_items?.length || 1) - 1}
                            className="flex items-center px-4 py-2 text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Next
                            <ChevronRight className="w-5 h-5 ml-1" />
                          </button>
                        </div>
                      </>
                    )
                  })()}
                </div>
              )}

              <div className="flex space-x-3 mt-6">
                <button
                  type="button"
                  onClick={() => {
                    setShowLoadedQuantitiesModal(false)
                    setSelectedAssignmentForLoading(null)
                    setLoadedQuantities({})
                    setBagCounts({})
                  }}
                  className="flex-1 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
                  disabled={loadingInProgress}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveLoadedQuantities}
                  disabled={loadingInProgress}
                  className="flex-1 flex items-center justify-center px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors disabled:opacity-50"
                >
                  {loadingInProgress ? (
                    'Saving...'
                  ) : (
                    <>
                      <Save className="w-4 h-4 mr-2" />
                      Save Loaded Quantities
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
export default AssignOnDemandProducts