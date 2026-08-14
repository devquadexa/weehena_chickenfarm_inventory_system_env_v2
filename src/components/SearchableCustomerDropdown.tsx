import React, { useState, useEffect, useRef } from 'react'
import { User, Search, Check } from 'lucide-react'

interface SearchableCustomerDropdownProps {
  customers: Array<{ id: string; name: string; payment_category?: string }>
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

export const SearchableCustomerDropdown: React.FC<SearchableCustomerDropdownProps> = ({
  customers,
  value,
  onChange,
  placeholder = "All Customers"
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [filteredCustomers, setFilteredCustomers] = useState(customers)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  
  // Get the selected customer name for display
  const selectedCustomerName = value === 'all' 
    ? placeholder 
    : customers.find(c => c.id === value)?.name || placeholder

  // Filter customers based on search term
  useEffect(() => {
    if (searchTerm.trim() === '') {
      setFilteredCustomers(customers)
    } else {
      const filtered = customers.filter(customer =>
        customer.name.toLowerCase().includes(searchTerm.toLowerCase())
      )
      setFilteredCustomers(filtered)
    }
    setHighlightedIndex(-1) // Reset highlighted index when filtering
  }, [searchTerm, customers])

  // Handle click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        setSearchTerm('')
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus()
    }
  }, [isOpen])

  const handleSelect = (customerId: string) => {
    onChange(customerId)
    setIsOpen(false)
    setSearchTerm('')
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) return

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIndex(prev => {
          const next = prev + 1
          const totalItems = filteredCustomers.length + 1 // +1 for "All Customers"
          return next < totalItems ? next : prev
        })
        break

      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIndex(prev => {
          const next = prev - 1
          return next >= -1 ? next : prev
        })
        break

      case 'Enter':
        e.preventDefault()
        if (highlightedIndex === -1) return
        
        if (highlightedIndex === 0) {
          // "All Customers" selected
          handleSelect('all')
        } else {
          const customerIndex = highlightedIndex - 1
          if (filteredCustomers[customerIndex]) {
            handleSelect(filteredCustomers[customerIndex].id)
          }
        }
        break

      case 'Escape':
        e.preventDefault()
        setIsOpen(false)
        setSearchTerm('')
        break

      default:
        break
    }
  }

  const handleToggle = () => {
    setIsOpen(prev => !prev)
  }

  return (
    <div className="relative w-full" ref={dropdownRef}>
      {/* User icon */}
      <User className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4 z-10" />
      
      {/* Toggle button */}
      <button
        type="button"
        onClick={handleToggle}
className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent bg-white text-left flex items-center justify-between h-[42px]"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
      >
      <span className={`truncate ${value === 'all' ? 'text-gray-500' : 'text-gray-900'}`}>
        {selectedCustomerName}
      </span>
        <svg
          className={`w-4 h-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {isOpen && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-80 flex flex-col">
          {/* Search input */}
          <div className="p-2 border-b border-gray-200">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Search customers..."
                className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
          </div>

          {/* Customer list */}
          <div className="max-h-60 overflow-y-auto" role="listbox">
            {/* "All Customers" option */}
            <div
              role="option"
              aria-selected={value === 'all'}
              onClick={() => handleSelect('all')}
              className={`px-4 py-2 hover:bg-gray-100 cursor-pointer flex items-center justify-between ${
                highlightedIndex === 0 ? 'bg-gray-100' : ''
              } ${value === 'all' ? 'bg-red-50 text-red-700' : ''}`}
              onMouseEnter={() => setHighlightedIndex(0)}
            >
              <span className="font-medium">{placeholder}</span>
              {value === 'all' && <Check className="w-4 h-4 text-red-600" />}
            </div>

            {/* Customer options */}
            {filteredCustomers.length > 0 ? (
              filteredCustomers.map((customer, index) => {
                const optionIndex = index + 1 // +1 because "All Customers" is at index 0
                const isSelected = value === customer.id
                return (
                  <div
                    key={customer.id}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(customer.id)}
                    className={`px-4 py-2 hover:bg-gray-100 cursor-pointer flex items-center justify-between ${
                      highlightedIndex === optionIndex ? 'bg-gray-100' : ''
                    } ${isSelected ? 'bg-red-50 text-red-700' : ''}`}
                    onMouseEnter={() => setHighlightedIndex(optionIndex)}
                  >
                    <div className="flex flex-col">
                      <span className="truncate max-w-[200px]">{customer.name}</span>
                      {customer.payment_category && (
                        <span className="text-xs text-gray-500 mt-0.5">
                          {customer.payment_category}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-red-600 flex-shrink-0 ml-2" />}
                  </div>
                )
              })
            ) : (
              <div className="px-4 py-3 text-sm text-gray-500 text-center">
                No customers found for "{searchTerm}"
              </div>
            )}
          </div>

          {/* Empty state when no customers exist */}
          {customers.length === 0 && (
            <div className="px-4 py-3 text-sm text-gray-500 text-center">
              No customers available
            </div>
          )}
        </div>
      )}
    </div>
  )
}