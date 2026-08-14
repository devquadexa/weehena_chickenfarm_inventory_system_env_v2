import React, { useState, useEffect } from 'react';
import { X, Save, AlertCircle, Package, ChevronLeft, ChevronRight, CheckCircle2 } from 'lucide-react';
import { Order, OrderItem, Product } from '../lib/supabase';
import { formatCurrency } from '../utils/formatters';

// Helper function to convert from kg to display unit
const convertFromKg = (kgValue: number, unitType: string, weightPerPackKg?: number): number => {
  if (unitType === 'Packs' && weightPerPackKg && weightPerPackKg > 0) {
    return kgValue / weightPerPackKg;
  } else if (unitType === 'g') {
    return kgValue * 1000;
  }
  return kgValue;
};

// Helper function to convert from display unit to kg
const convertToKg = (displayValue: number, unitType: string, weightPerPackKg?: number): number => {
  if (unitType === 'Packs' && weightPerPackKg && weightPerPackKg > 0) {
    return displayValue * weightPerPackKg;
  } else if (unitType === 'g') {
    return displayValue / 1000;
  }
  return displayValue;
};

interface LoadedQuantityModalProps {
  order: Order & { 
    order_items: (OrderItem & { products: Product })[];
    customers: { name: string };
  };
  onClose: () => void;
  onConfirm: (orderId: string, itemsData: Array<{ 
    itemId: string; 
    loadedQuantity: number | null;
    bagCount: number | null;
    notAvailable: boolean;
  }>, isDraft: boolean) => Promise<void>;
  loading: boolean;
}

export const LoadedQuantityModal: React.FC<LoadedQuantityModalProps> = ({
  order,
  onClose,
  onConfirm,
  loading,
}) => {
  const [itemsData, setItemsData] = useState<Array<{
    itemId: string;
    productName: string;
    originalQuantity: number;
    unitType: string;
    weightPerPackKg?: number;
    loadedQuantity: string;
    bagCount: string;
    previousLoadedBy?: string;
    previousLoadedAt?: string;
    previousBagCount?: number;
    previousBagCountUpdatedAt?: string;
    notAvailable: boolean;
    isSausage: boolean;
  }>>([]);
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [completionStatus, setCompletionStatus] = useState<{
    completed: number;
    total: number;
    isComplete: boolean;
  }>({ completed: 0, total: 0, isComplete: false });

  // Helper function to determine product status
  const getProductStatus = (item: typeof itemsData[0]) => {
    if (item.notAvailable) return 'unavailable';
    
    const hasLoadedQty = item.loadedQuantity && item.loadedQuantity.trim() !== '';
    const hasBagCount = item.bagCount && item.bagCount.trim() !== '';
    
    if (item.isSausage) {
      if (hasLoadedQty) return 'complete';
      return 'empty';
    }
    
    if (hasLoadedQty && hasBagCount) return 'complete';
    if (hasLoadedQty || hasBagCount) return 'partial';
    return 'empty';
  };

  // Helper function to get status text
  const getStatusText = (status: string) => {
    switch (status) {
      case 'complete': return 'Complete';
      case 'partial': return 'Partial';
      case 'unavailable': return 'Not Available';
      default: return 'Not Set';
    }
  };

  // Helper function to get status color classes
  const getStatusColorClasses = (status: string) => {
    switch (status) {
      case 'complete': return 'text-green-600 bg-green-50 border-green-200';
      case 'partial': return 'text-amber-600 bg-amber-50 border-amber-200';
      case 'unavailable': return 'text-red-600 bg-red-50 border-red-200';
      default: return 'text-gray-600 bg-gray-50 border-gray-200';
    }
  };

  useEffect(() => {
    const initialData = order.order_items.map(item => {
      const unitType = item.products?.unit_type || 'Kg';
      const weightPerPackKg = item.products?.weight_per_pack_kg;
      const categoryName = item.products?.categories?.category_name;
      const isSausage = categoryName === 'Sausages';
      
      // Convert original quantity from kg to display unit
      const displayOriginalQuantity = convertFromKg(item.quantity, unitType, weightPerPackKg);
      
      // Convert loaded quantity from kg to display unit if it exists
      let displayLoadedQuantity = '';
      if (item.loaded_quantity !== null && item.loaded_quantity !== undefined) {
        displayLoadedQuantity = convertFromKg(item.loaded_quantity, unitType, weightPerPackKg).toString();
      } else {
        displayLoadedQuantity = displayOriginalQuantity.toString();
      }
      
      return {
        itemId: item.id,
        productName: item.products?.name || 'Unknown Product',
        originalQuantity: displayOriginalQuantity,
        unitType: unitType,
        weightPerPackKg: weightPerPackKg,
        loadedQuantity: displayLoadedQuantity,
        bagCount: item.bag_count !== null && item.bag_count !== undefined ? item.bag_count.toString() : '',
        previousLoadedBy: item.loaded_quantity_updated_by || undefined,
        previousLoadedAt: item.loaded_quantity_updated_at || undefined,
        previousBagCount: item.bag_count || undefined,
        previousBagCountUpdatedAt: item.bag_count_updated_at || undefined,
        notAvailable: item.not_available === true,
        isSausage: isSausage,
      };
    });
    setItemsData(initialData);
  }, [order]);

  useEffect(() => {
    const total = itemsData.length;
    const completed = itemsData.filter(item => {
      const hasLoadedQty = item.loadedQuantity && item.loadedQuantity.trim() !== '';
      const hasBagCount = item.bagCount && item.bagCount.trim() !== '';
      
      if (item.isSausage) {
        return item.notAvailable || hasLoadedQty;
      }
      
      return item.notAvailable || (hasLoadedQty && hasBagCount);
    }).length;
    
    setCompletionStatus({
      completed,
      total,
      isComplete: completed === total
    });
  }, [itemsData]);

  const handleLoadedQuantityChange = (itemId: string, value: string) => {
    setItemsData(prev => prev.map(item =>
      item.itemId === itemId ? { ...item, loadedQuantity: value } : item
    ));
  };

  const handleBagCountChange = (itemId: string, value: string) => {
    // Only allow positive integers
    const cleanedValue = value.replace(/[^\d]/g, '');
    setItemsData(prev => prev.map(item =>
      item.itemId === itemId ? { ...item, bagCount: cleanedValue } : item
    ));
  };

  const handleNotAvailableToggle = (itemId: string) => {
    setItemsData(prev => prev.map(item => {
      if (item.itemId !== itemId) return item;
      const toggling = !item.notAvailable;
      return {
        ...item,
        notAvailable: toggling,
        loadedQuantity: toggling ? '0' : '',
        bagCount: toggling ? '0' : '',
      };
    }));
  };

  const handlePreviousProduct = () => {
    setSelectedItemIndex(prev => (prev > 0 ? prev - 1 : itemsData.length - 1));
  };

  const handleNextProduct = () => {
    setSelectedItemIndex(prev => (prev < itemsData.length - 1 ? prev + 1 : 0));
  };

  const validateAndSubmit = async () => {
    setError(null);

    // Check if at least one product has data
    const hasAnyData = itemsData.some(item => 
      item.notAvailable ||
      (item.loadedQuantity && item.loadedQuantity.trim() !== '') || 
      (item.bagCount && item.bagCount.trim() !== '')
    );

    if (!hasAnyData) {
      setError('Please fill at least one product\'s loaded quantity and bag count.');
      return;
    }

    // Determine if this is a draft or complete submission
    const isDraft = !completionStatus.isComplete;

    // Validate filled items
    for (const item of itemsData) {
      // Skip validation for items marked as not available
      if (item.notAvailable) continue;

      const hasLoadedQty = item.loadedQuantity && item.loadedQuantity.trim() !== '';
      const hasBagCount = item.bagCount && item.bagCount.trim() !== '';

      // If either field is filled, validate it
      if (hasLoadedQty) {
        const loadedQtyDisplay = parseFloat(item.loadedQuantity);
        
        if (isNaN(loadedQtyDisplay) || loadedQtyDisplay <= 0) {
          setError(`Invalid loaded quantity for ${item.productName}. Must be a positive number.`);
          return;
        }
        
        // Convert to kg for database storage
        const loadedQtyKg = convertToKg(loadedQtyDisplay, item.unitType, item.weightPerPackKg);
        const roundedQtyKg = parseFloat(loadedQtyKg.toFixed(2));
        
        // Optional warning for significant differences (compare kg values)
        const originalKg = convertToKg(item.originalQuantity, item.unitType, item.weightPerPackKg);
        const difference = Math.abs(loadedQtyKg - originalKg);
        const percentDiff = (difference / originalKg) * 100;
        if (percentDiff > 50) {
          const confirmed = window.confirm(
            `Loaded quantity for ${item.productName} differs by ${percentDiff.toFixed(1)}% from original (${item.originalQuantity} ${item.unitType}). Continue?`
          );
          if (!confirmed) return;
        }
      }

      if (hasBagCount && !item.isSausage) {
        const bagCountNum = parseInt(item.bagCount);
        if (isNaN(bagCountNum) || bagCountNum <= 0) {
          setError(`Invalid bag count for ${item.productName}. Must be a positive whole number.`);
          return;
        }
      }

      // For complete submission, both fields must be filled
      if (!isDraft && (!hasLoadedQty || (!hasBagCount && !item.isSausage))) {
        setError(`All products must have both loaded quantity and bag count filled.`);
        return;
      }
    }

    // Show confirmation for draft saves
    if (isDraft) {
      const confirmed = window.confirm(
        `You have only filled ${completionStatus.completed} of ${completionStatus.total} products. This will be saved as a draft. Sales representatives will not see this order until all products are completed. Continue?`
      );
      if (!confirmed) return;
    }

    // Prepare data for submission
    const submissionData = itemsData.map(item => {
      const hasLoadedQty = item.loadedQuantity && item.loadedQuantity.trim() !== '';
      const hasBagCount = item.bagCount && item.bagCount.trim() !== '';
      
      let loadedQuantityKg = null;
      if (!item.notAvailable && hasLoadedQty) {
        const loadedQtyDisplay = parseFloat(item.loadedQuantity);
        loadedQuantityKg = convertToKg(loadedQtyDisplay, item.unitType, item.weightPerPackKg);
        loadedQuantityKg = parseFloat(loadedQuantityKg.toFixed(2));
      }
      
      return {
        itemId: item.itemId,
        loadedQuantity: item.notAvailable ? null : (hasLoadedQty ? loadedQuantityKg : null),
        bagCount: item.isSausage ? null : (item.notAvailable ? null : (hasBagCount ? parseInt(item.bagCount) : null)),
        notAvailable: item.notAvailable,
      };
    });

    try {
      await onConfirm(order.id, submissionData, isDraft);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to update loaded quantities.');
    }
  };

  const selectedItem = itemsData[selectedItemIndex];
  const selectedItemStatus = selectedItem ? getProductStatus(selectedItem) : 'empty';

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex justify-between items-center">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Set Loaded Quantities</h2>
            <p className="text-sm text-gray-600 mt-1">Order {order.order_display_id} - {order.customers.name}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Content */}
        <div className="px-6 py-4">
          <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-blue-900">
                  Completion Status: {completionStatus.completed} of {completionStatus.total} products
                </p>
                <p className="text-xs text-blue-700 mt-1">
                  {completionStatus.isComplete 
                    ? 'All products are ready for confirmation' 
                    : 'Fill remaining products or save as draft'}
                </p>
              </div>
              <div className="flex items-center">
                <div className="w-16 h-16 relative">
                  <svg className="w-full h-full transform -rotate-90">
                    <circle
                      cx="32"
                      cy="32"
                      r="28"
                      stroke="#e5e7eb"
                      strokeWidth="8"
                      fill="none"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r="28"
                      stroke={completionStatus.isComplete ? '#10b981' : '#f59e0b'}
                      strokeWidth="8"
                      fill="none"
                      strokeDasharray={`${(completionStatus.completed / completionStatus.total) * 175.929} 175.929`}
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-sm font-bold text-gray-700">
                      {Math.round((completionStatus.completed / completionStatus.total) * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start">
              <AlertCircle className="w-5 h-5 text-red-600 mr-3 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-red-800">{error}</div>
            </div>
          )}

          {/* Product Dropdown Selector */}
          <div className="mb-6">
            <label htmlFor="product-select" className="block text-sm font-medium text-gray-700 mb-2">
              Select Product
            </label>
            <select
              id="product-select"
              value={selectedItemIndex}
              onChange={(e) => setSelectedItemIndex(Number(e.target.value))}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              {itemsData.map((item, index) => {
                const status = getProductStatus(item);
                const statusText = getStatusText(status);
                return (
                  <option key={item.itemId} value={index}>
                    {item.productName} - {statusText}
                  </option>
                );
              })}
            </select>
            
            {/* Status badge for selected product */}
            {selectedItem && (
              <div className="mt-3 flex items-center">
                <span className={`text-sm px-3 py-1 rounded-full border ${getStatusColorClasses(selectedItemStatus)}`}>
                  Status: {getStatusText(selectedItemStatus)}
                </span>
              </div>
            )}
          </div>

          {/* Active Product Entry Panel */}
          {selectedItem && (
            <div className="border border-gray-200 rounded-lg p-6 bg-white">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-gray-900">{selectedItem.productName}</h3>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={handlePreviousProduct}
                    className="p-2 rounded-full border border-gray-300 hover:bg-gray-50"
                  >
                    <ChevronLeft className="w-5 h-5 text-gray-600" />
                  </button>
                  <button
                    onClick={handleNextProduct}
                    className="p-2 rounded-full border border-gray-300 hover:bg-gray-50"
                  >
                    <ChevronRight className="w-5 h-5 text-gray-600" />
                  </button>
                </div>
              </div>

              <p className="text-sm text-gray-600 mb-4">
                Original: <span className="font-medium">{selectedItem.originalQuantity} {selectedItem.unitType}</span>
              </p>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Loaded Quantity <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={selectedItem.loadedQuantity}
                      onChange={(e) => handleLoadedQuantityChange(selectedItem.itemId, e.target.value)}
                      disabled={selectedItem.notAvailable}
                      className={`w-full px-4 py-3 text-lg border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                        selectedItem.notAvailable ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''
                      }`}
                      placeholder="Enter loaded quantity"
                    />
                    <span className="absolute right-4 top-3 text-gray-500">{selectedItem.unitType}</span>
                  </div>
                </div>

                {!selectedItem.isSausage && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Number of Bags
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={selectedItem.bagCount}
                        onChange={(e) => handleBagCountChange(selectedItem.itemId, e.target.value)}
                        disabled={selectedItem.notAvailable}
                        className={`w-full px-4 py-3 text-lg border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                          selectedItem.notAvailable ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : ''
                        }`}
                        placeholder="Enter number of bags"
                      />
                      <span className="absolute right-4 top-3 text-gray-500">Bags</span>
                    </div>
                    {selectedItem.previousBagCount && (
                      <p className="text-xs text-gray-500 mt-1">
                        Previous: {selectedItem.previousBagCount} bags
                        {selectedItem.previousBagCountUpdatedAt && ` (${new Date(selectedItem.previousBagCountUpdatedAt).toLocaleString()})`}
                      </p>
                    )}
                  </div>
                )}

                {/* Not Available Toggle */}
                <div className="flex items-center justify-between p-4 border border-dashed border-red-200 rounded-lg bg-red-50">
                  <div>
                    <p className="text-sm font-medium text-red-800">Mark as Not Available</p>
                    <p className="text-xs text-red-600 mt-0.5">
                      Use this if the product cannot be loaded
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleNotAvailableToggle(selectedItem.itemId)}
                    className={`relative w-12 h-6 rounded-full transition-colors ${
                      selectedItem.notAvailable ? 'bg-red-500' : 'bg-gray-300'
                    }`}
                  >
                    <span className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                      selectedItem.notAvailable ? 'translate-x-7' : 'translate-x-1'
                    }`} />
                  </button>
                </div>

                {selectedItem.previousLoadedAt && (
                  <p className="text-xs text-amber-600 mt-2">
                    Previously updated on {new Date(selectedItem.previousLoadedAt).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-200 px-6 py-4 flex justify-end space-x-3">
          <button
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={validateAndSubmit}
            disabled={loading}
            className={`px-4 py-2 text-white rounded-lg disabled:opacity-50 flex items-center ${
              completionStatus.isComplete
                ? 'bg-green-600 hover:bg-green-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {loading ? (
              <>
                <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Saving...
              </>
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" />
                {completionStatus.isComplete ? 'Confirm and Save' : 'Save as Draft'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};