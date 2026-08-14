import React from 'react'
import { OnDemandOrder, OnDemandAssignmentItem, Product, Customer } from '../lib/supabase'
// Logo removed for 80mm thermal printer compatibility
import { formatCurrency, formatDate } from '../utils/formatters'
import { WEIGHT_UNIT } from '../utils/units'
import { PaymentMethodType } from '../utils/staticPaymentMethods'
import { formatBagWeight } from '../utils/weightConversion';

interface OnDemandBillPrintLayoutProps {
  order: OnDemandOrder & {
    customer_details?: Customer;
    product_details?: (OnDemandAssignmentItem & { products: Product })[];
    sales_rep_username?: string;
  };
  paymentMethod: PaymentMethodType | null;
  receiptNo: string;
  transactionAmount: number;
  previouslyCollected: number;
  totalCollected: number;
  remainingBalance: number;
  paymentStatusText: string;
}

export const OnDemandBillPrintLayout: React.FC<OnDemandBillPrintLayoutProps> = ({
  order,
  paymentMethod,
  receiptNo,
  transactionAmount,
  previouslyCollected,
  totalCollected,
  remainingBalance,
  paymentStatusText,
}) => {
  const getTotalAmount = () => {
    return order.total_amount;
  };

  return (
    <div
      style={{
        fontFamily: "'Courier New', Courier, monospace",
        maxWidth: '80mm',
        width: '80mm',
        margin: '0 auto',
        padding: '10px',
        backgroundColor: '#fff',
        color: '#000',
        fontSize: '12px',
        lineHeight: '1.5',
        fontWeight: '400',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {/* Header - Optimized for 80mm thermal printer */}
      <div style={{ textAlign: 'center', marginBottom: '10px', borderBottom: '1px solid #000', paddingBottom: '8px' }}>
        <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: '0 0 2px 0', letterSpacing: '1px', color: '#000' }}>WEEHENA FARMS</h1>
        <p style={{ fontSize: '11px', margin: '0 0 6px 0', color: '#000', fontWeight: '400' }}>A Taste with Quality</p>
        
        {/* ORDER TYPE INDICATOR */}
        <p style={{ fontSize: '12px', fontWeight: 'bold', margin: '6px 0', borderTop: '1px solid #000', borderBottom: '1px solid #000', padding: '3px 0', letterSpacing: '1px' }}>ON DEMAND ORDER</p>
        
        <p style={{ fontSize: '14px', fontWeight: 'bold', margin: '4px 0', letterSpacing: '0.5px' }}>SALES RECEIPT</p>
        <p style={{ fontSize: '11px', margin: '2px 0', fontWeight: '400' }}>Date: {formatDate(order.sale_date || order.created_at)}</p>
        <p style={{ fontSize: '11px', margin: '2px 0', fontWeight: '400' }}>
          Receipt No: <span style={{ fontWeight: 'bold' }}>{receiptNo}</span>
        </p>
      </div>

      {/* Bill To - Enhanced spacing */}
      <div style={{ marginBottom: '8px', fontSize: '11px', lineHeight: '1.6' }}>
        <p style={{ fontSize: '11px', fontWeight: 'bold', margin: '0 0 3px 0', borderBottom: '1px solid #000', paddingBottom: '2px' }}>BILL TO:</p>
        <p style={{ margin: '2px 0', fontWeight: 'bold', fontSize: '12px' }}>{order.customer_name}</p>
        {order.customer_details?.address && (
          <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>{order.customer_details.address}</p>
        )}
        <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>Phone: {order.customer_phone || order.customer_details?.phone_number || 'N/A'}</p>
        {order.customer_details?.vat_status && (
          <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>VAT Status: {order.customer_details.vat_status}</p>
        )}
        {order.customer_details?.vat_status === 'VAT' && order.customer_details?.tin_number && (
          <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>TIN: {order.customer_details.tin_number}</p>
        )}
      </div>

      {/* Order Details - Enhanced spacing */}
      <div style={{ marginBottom: '8px', fontSize: '11px', lineHeight: '1.6' }}>
        <p style={{ fontSize: '11px', fontWeight: 'bold', margin: '0 0 3px 0', borderBottom: '1px solid #000', paddingBottom: '2px' }}>ORDER DETAILS:</p>
        <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>
          Order ID: <span style={{ fontWeight: 'bold' }}>{order.on_demand_order_display_id}</span>
        </p>
        <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>
          Sales Rep: <span style={{ fontWeight: 'bold' }}>{order.sales_rep_username || 'N/A'}</span>
        </p>
        <p style={{ margin: '2px 0', fontWeight: '400', fontSize: '11px' }}>
          Payment: <span style={{ fontWeight: 'bold' }}>{paymentMethod?.label || paymentMethod?.value || 'N/A'}</span>
        </p>
      </div>

      {/* Order Items - Optimized layout */}
      <div style={{ marginBottom: '10px' }}>
        <p style={{ fontSize: '11px', fontWeight: 'bold', margin: '0 0 4px 0', borderBottom: '1px solid #000', paddingBottom: '2px' }}>ORDER ITEMS:</p>
        
        {/* Column Headers */}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 'bold', borderBottom: '1px solid #000', paddingBottom: '3px', marginBottom: '4px' }}>
          <span style={{ textDecoration: 'underline', flex: '2' }}>Item</span>
          <span style={{ textDecoration: 'underline', textAlign: 'center', flex: '1' }}>Qty</span>
          <span style={{ textDecoration: 'underline', textAlign: 'right', flex: '1' }}>Price</span>
        </div>

        {order.product_details?.map((item, index) => (
          <div key={index} style={{ 
            marginBottom: '6px', 
            paddingBottom: '4px', 
            borderBottom: index < (order.product_details?.length || 0) - 1 ? '1px solid #000' : 'none'
          }}>
            <p style={{ margin: '0 0 1px 0', fontSize: '12px', fontWeight: 'bold' }}>
              {item.products.name}
            </p>
            <p style={{ margin: '0 0 1px 0', fontSize: '10px', fontWeight: '400' }}>
              ID: {item.products.product_id || item.products.sku || 'N/A'}
            </p>
            {item.bag_weight && (
              <p style={{ margin: '0 0 1px 0', fontSize: '10px', fontWeight: '400' }}>
                Bag Weight: {formatBagWeight(item.bag_weight)}
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: '400' }}>
              <span style={{ flex: '2' }}>{item.sold_quantity} x {formatCurrency(item.selling_price)}</span>
              <span style={{ fontWeight: 'bold', textAlign: 'right', flex: '1' }}>{formatCurrency(item.sold_quantity * item.selling_price)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Payment Summary - Right aligned amounts with enhanced spacing */}
      <div style={{ 
        marginBottom: '10px',
        padding: '4px 0',
        borderTop: '1px solid #000',
        borderBottom: '1px solid #000',
      }}>
        <p style={{ fontSize: '11px', fontWeight: 'bold', margin: '0 0 4px 0', textAlign: 'center' }}>PAYMENT SUMMARY</p>
        
        <div style={{ fontSize: '13px', lineHeight: '1.9', fontWeight: '900', color: '#000' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0', paddingBottom: '3px', borderBottom: '1px solid #000', fontSize: '11px', fontWeight: '400' }}>
            <span>Total Order Value:</span>
            <span style={{ fontWeight: 'bold', textAlign: 'right' }}>{formatCurrency(getTotalAmount())}</span>
          </div>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0', fontSize: '11px', fontWeight: '400' }}>
            <span>Amount Paid Now:</span>
            <span style={{ fontWeight: 'bold', textAlign: 'right' }}>{formatCurrency(transactionAmount)}</span>
          </div>
          
          {previouslyCollected > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0', fontSize: '11px', fontWeight: '400' }}>
              <span>Previously Collected:</span>
              <span style={{ fontWeight: 'bold', textAlign: 'right' }}>{formatCurrency(previouslyCollected)}</span>
            </div>
          )}
          
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0', fontSize: '11px', fontWeight: '400' }}>
            <span>Total Collected:</span>
            <span style={{ fontWeight: 'bold', textAlign: 'right' }}>{formatCurrency(totalCollected)}</span>
          </div>
          
          {remainingBalance > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', margin: '4px 0', paddingTop: '3px', borderTop: '1px solid #000', fontSize: '12px', fontWeight: 'bold' }}>
              <span>Remaining Balance:</span>
              <span>{formatCurrency(remainingBalance)}</span>
            </div>
          )}
          
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '4px 0 2px 0', paddingTop: '3px', borderTop: '1px solid #000', fontSize: '11px', fontWeight: '400' }}>
            <span>Payment Method:</span>
            <span style={{ fontWeight: 'bold', textAlign: 'right' }}>{paymentMethod?.label || paymentMethod?.value || 'N/A'}</span>
          </div>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0', fontSize: '11px', fontWeight: '400' }}>
            <span>Payment Status:</span>
            <span style={{ fontWeight: 'bold', textAlign: 'right' }}>{paymentStatusText}</span>
          </div>
        </div>
      </div>

      {/* Grand Total - Bold and prominent */}
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        marginBottom: '10px',
        padding: '4px 0',
        borderTop: '1px solid #000',
        borderBottom: '1px solid #000',
        fontSize: '14px',
        fontWeight: 'bold',
      }}>
        <span>GRAND TOTAL:</span>
        <span>{formatCurrency(getTotalAmount())}</span>
      </div>

      {/* Total Bag Weight Summary */}
      {(() => {
        const totalBagWeight = order.product_details?.reduce((sum, item) => sum + (item.bag_weight || 0), 0) || 0;
        return totalBagWeight > 0 ? (
          <div style={{ marginBottom: '8px', padding: '4px 0', borderTop: '1px solid #000', fontSize: '11px', fontWeight: 'bold' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Total Bag Weight:</span>
              <span>{formatBagWeight(totalBagWeight)}</span>
            </div>
          </div>
        ) : null;
      })()}

      {/* Signature Line */}
      <div style={{ marginBottom: '10px', paddingTop: '10px', fontSize: '11px', fontWeight: '400' }}>
        <p style={{ margin: '0 0 4px 0', fontWeight: 'bold' }}>Signature:</p>
        <p style={{ margin: '0', letterSpacing: '1px' }}>..............................</p>
      </div>

      {/* Footer - Optimized for thermal printer */}
      <div style={{ 
        textAlign: 'center', 
        fontSize: '10px', 
        color: '#000', 
        paddingTop: '8px', 
        marginTop: '8px',
        borderTop: '1px solid #000',
        lineHeight: '1.6',
        fontWeight: '400'
      }}>
        <p style={{ margin: '2px 0' }}>Thank you for your business!</p>
        <p style={{ margin: '2px 0' }}>Weehena Farm - Quality Poultry Products</p>
        <p style={{ margin: '4px 0 0 0', fontSize: '10px' }}>
          Printed: {formatDate(new Date())} {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </p>
        <p style={{ margin: '2px 0 0 0', fontSize: '9px' }}>
          Powered By Quadexa
        </p>
      </div>
    </div>
  );
};