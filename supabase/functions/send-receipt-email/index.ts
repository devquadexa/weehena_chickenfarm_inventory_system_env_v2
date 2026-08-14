import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.50.4";
import nodemailer from "npm:nodemailer";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, x-internal-send-token",
};

// --- ENVIRONMENT VARIABLES ---
const AWS_REGION = Deno.env.get("AWS_REGION");
const SES_SMTP_USERNAME = Deno.env.get("SES_SMTP_USERNAME");
const SES_SMTP_PASSWORD = Deno.env.get("SES_SMTP_PASSWORD");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL");
const INTERNAL_SEND_TOKEN = Deno.env.get("INTERNAL_SEND_TOKEN");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

// --- MAIN FUNCTION ---
Deno.serve(async (req) => {
  try {
    console.log("=== Edge Function Started ===");

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 200, headers: corsHeaders });
    }
    // --- AUTHENTICATION ---
    const internalTokenHeader = req.headers.get("x-internal-send-token");
    console.log("Received internal token:", internalTokenHeader ? "Present" : "Missing");
    
    if (!INTERNAL_SEND_TOKEN || internalTokenHeader !== INTERNAL_SEND_TOKEN) {
      console.error("Unauthorized: Invalid or missing internal token");
      return new Response(
        JSON.stringify({
          success: false,
          error: "Unauthorized: Invalid internal token",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- PARSE REQUEST BODY ---
    let requestData;
    try {
      requestData = await req.json();
      console.log("Received order data for email");
    } catch (parseError) {
      console.error("Invalid JSON body:", parseError);
      return new Response(
        JSON.stringify({ success: false, error: "Invalid JSON body" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // --- DESTRUCTURE REQUEST FIELDS ---
    const {
      emailType,         // NEW: 'tax_invoice' or undefined (defaults to receipt)
      to: customerEmail,
      customerName,
      orderDisplayId,
      receiptNo,
      totalAmount,
      paymentMethod,
      orderItems,
      orderDate,
      salesRepName,
      vehicleNumber,
      orderId,
      // NEW: Tax invoice specific fields
      invoiceNo,
      deliveryDate,
      totalExVat,
      vatAmount,
      totalIncVat,
      customerTIN,
      customerAddress,
      customerPhone,
    } = requestData;

    // --- VALIDATE ENVIRONMENT VARIABLES ---
    const missingEnvVars = [];
    if (!AWS_REGION) missingEnvVars.push("AWS_REGION");
    if (!SES_SMTP_USERNAME) missingEnvVars.push("SES_SMTP_USERNAME");
    if (!SES_SMTP_PASSWORD) missingEnvVars.push("SES_SMTP_PASSWORD");
    if (!FROM_EMAIL) missingEnvVars.push("FROM_EMAIL");
    if (!SUPABASE_URL) missingEnvVars.push("SUPABASE_URL");
    if (!SUPABASE_SERVICE_ROLE_KEY) missingEnvVars.push("SUPABASE_SERVICE_ROLE_KEY");

    if (missingEnvVars.length > 0) {
      console.error("Missing environment variables:", missingEnvVars);
      throw new Error(`Missing environment variables: ${missingEnvVars.join(", ")}`);
    }

    console.log("AWS Region:", AWS_REGION);
    console.log("SES SMTP Username present:", SES_SMTP_USERNAME ? "Yes" : "No");
    console.log("SES SMTP Password present:", SES_SMTP_PASSWORD ? "Yes" : "No");
    console.log("From Email:", FROM_EMAIL);

    // --- VALIDATE REQUIRED FIELDS ---
    if (!customerEmail || !customerName || !orderDisplayId) {
      throw new Error("Missing required fields: customerEmail, customerName, or orderDisplayId");
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(customerEmail)) {
      throw new Error("Invalid email format");
    }

    // --- INITIALIZE SUPABASE CLIENT ---
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // --- GENERATE EMAIL HTML ---
    let emailHtml: string
    let emailSubject: string
    let emailText: string

    if (emailType === 'tax_invoice') {
      // ---- TAX INVOICE EMAIL TEMPLATE ----
      const fmt = (n: number) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

      const numberToWords = (num: number): string => {
        if (num === 0) return 'Zero Rupees Only'
        const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
          'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
          'Seventeen', 'Eighteen', 'Nineteen']
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
        const convertHundreds = (n: number): string => {
          if (n >= 100) return ones[Math.floor(n / 100)] + ' Hundred ' + convertHundreds(n % 100)
          if (n >= 20) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ones[n % 10] : '')
          return ones[n]
        }
        const intPart = Math.floor(num)
        const decPart = Math.round((num - intPart) * 100)
        let result = ''
        if (intPart >= 100000) {
          result += convertHundreds(Math.floor(intPart / 100000)) + ' Lakh '
          const rem = intPart % 100000
          if (rem >= 1000) result += convertHundreds(Math.floor(rem / 1000)) + ' Thousand '
          result += convertHundreds(rem % 1000)
        } else if (intPart >= 1000) {
          result += convertHundreds(Math.floor(intPart / 1000)) + ' Thousand '
          result += convertHundreds(intPart % 1000)
        } else {
          result += convertHundreds(intPart)
        }
        result = result.trim() + ' Rupees'
        if (decPart > 0) result += ' and ' + convertHundreds(decPart) + ' Cents'
        return result + ' Only'
      }

      const itemRowsHtml = (orderItems || []).map((item: any, i: number) => `
        <tr style="background: ${i % 2 === 0 ? '#ffffff' : '#f9fafb'};">
          <td style="border-bottom:1px solid #e5e7eb;padding:9px 12px;font-size:11px;color:#374151;">${i + 1}</td>
          <td style="border-bottom:1px solid #e5e7eb;padding:9px 12px;font-size:11px;color:#111827;font-weight:500;">${item.productName}</td>
          <td style="border-bottom:1px solid #e5e7eb;padding:9px 12px;font-size:11px;color:#374151;text-align:center;">${item.quantity} ${item.unitType || 'Kg'}</td>
          <td style="border-bottom:1px solid #e5e7eb;padding:9px 12px;font-size:11px;color:#374151;text-align:right;">Rs. ${fmt(item.price)}</td>
          <td style="border-bottom:1px solid #e5e7eb;padding:9px 12px;font-size:11px;color:#374151;text-align:right;">Rs. ${fmt(item.amount)}</td>
        </tr>`).join('')

      emailSubject = `Tax Invoice ${invoiceNo} - Order ${orderDisplayId}`
      emailText = `Tax Invoice ${invoiceNo} for Order ${orderDisplayId}\nTotal Amount incl. VAT: Rs. ${fmt(totalIncVat)}\n\nThank you for your business!`
      emailHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:Arial,sans-serif;margin:0;padding:0;background:#f3f4f6;">
<div style="max-width:700px;margin:30px auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">

  <!-- Header -->
  <div style="background:#1a2e4a;padding:18px 28px;display:flex;justify-content:space-between;align-items:center;">
    <div>
      <div style="font-size:22px;font-weight:bold;color:#fff;letter-spacing:1.5px;">Weehena Farm</div>
      <div style="font-size:10px;color:#93c5fd;margin-top:3px;">Weehena, Rambukkana, Sri Lanka &nbsp;|&nbsp; +94 35 2265 000</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:18px;font-weight:bold;color:#fff;letter-spacing:2px;">TAX INVOICE</div>
      <div style="font-size:10px;color:#93c5fd;margin-top:3px;">TIN: 112345678-7000</div>
    </div>
  </div>

  <!-- Invoice Meta Strip -->
  <div style="background:#f0f4f8;border-left:4px solid #1a2e4a;padding:10px 20px;display:flex;justify-content:space-between;">
    <div>
      <div style="font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;">Invoice No.</div>
      <div style="font-size:15px;font-weight:bold;color:#1a2e4a;">${invoiceNo}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;">Date of Invoice</div>
      <div style="font-size:13px;font-weight:bold;color:#1a2e4a;">${deliveryDate}</div>
    </div>
  </div>

  <div style="padding:20px 28px;">

    <!-- Bill From / Bill To -->
    <table style="width:100%;border-collapse:collapse;border:1px solid #d1d5db;margin-bottom:16px;">
      <tr>
        <td style="width:50%;padding:14px 16px;vertical-align:top;border-right:1px solid #d1d5db;background:#f9fafb;">
          <div style="font-size:9px;font-weight:bold;text-transform:uppercase;letter-spacing:1.2px;color:#6b7280;margin-bottom:6px;">Bill From</div>
          <div style="margin-bottom:4px;font-size:11px;"><strong>TIN:</strong> 112345678-7000</div>
          <div style="margin-bottom:4px;font-size:11px;"><strong>Name:</strong> Weehena Farm</div>
          <div style="margin-bottom:4px;font-size:11px;"><strong>Address:</strong> Weehena, Rambukkana, Sri Lanka</div>
          <div style="font-size:11px;"><strong>Telephone:</strong> +94 35 2265 000</div>
        </td>
        <td style="width:50%;padding:14px 16px;vertical-align:top;background:#ffffff;">
          <div style="font-size:9px;font-weight:bold;text-transform:uppercase;letter-spacing:1.2px;color:#6b7280;margin-bottom:6px;">Bill To</div>
          <div style="margin-bottom:4px;font-size:11px;"><strong>TIN:</strong> ${customerTIN || 'N/A'}</div>
          <div style="margin-bottom:4px;font-size:11px;"><strong>Name:</strong> ${customerName}</div>
          <div style="margin-bottom:4px;font-size:11px;"><strong>Address:</strong> ${customerAddress || 'N/A'}</div>
          <div style="font-size:11px;"><strong>Telephone:</strong> ${customerPhone || 'N/A'}</div>
        </td>
      </tr>
    </table>

    <!-- Items Table -->
    <table style="width:100%;border-collapse:collapse;border:1px solid #d1d5db;margin-bottom:16px;">
      <thead>
        <tr style="background:#1a2e4a;">
          <th style="padding:10px 12px;font-size:10px;color:#fff;text-align:left;width:8%;">Ref</th>
          <th style="padding:10px 12px;font-size:10px;color:#fff;text-align:left;width:40%;">Description</th>
          <th style="padding:10px 12px;font-size:10px;color:#fff;text-align:center;width:15%;">Quantity</th>
          <th style="padding:10px 12px;font-size:10px;color:#fff;text-align:right;width:18%;">Unit Price</th>
          <th style="padding:10px 12px;font-size:10px;color:#fff;text-align:right;width:19%;">Amount Excl. VAT</th>
        </tr>
      </thead>
      <tbody>${itemRowsHtml}</tbody>
    </table>

    <!-- Totals -->
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px;">
      <table style="width:55%;border-collapse:collapse;border:1px solid #d1d5db;">
        <tr style="background:#f9fafb;">
          <td style="padding:9px 14px;font-size:11px;color:#374151;border-bottom:1px solid #e5e7eb;">Total Value of Supply</td>
          <td style="padding:9px 14px;font-size:11px;color:#1a2e4a;text-align:right;border-bottom:1px solid #e5e7eb;font-weight:600;">Rs. ${fmt(totalExVat)}</td>
        </tr>
        <tr style="background:#f9fafb;">
          <td style="padding:9px 14px;font-size:11px;color:#374151;border-bottom:1px solid #e5e7eb;">VAT @ 18%</td>
          <td style="padding:9px 14px;font-size:11px;color:#1a2e4a;text-align:right;border-bottom:1px solid #e5e7eb;font-weight:600;">Rs. ${fmt(vatAmount)}</td>
        </tr>
        <tr style="background:#1a2e4a;">
          <td style="padding:11px 14px;font-size:12px;color:#fff;font-weight:bold;">Total Amount incl. VAT</td>
          <td style="padding:11px 14px;font-size:13px;color:#fff;text-align:right;font-weight:bold;">Rs. ${fmt(totalIncVat)}</td>
        </tr>
      </table>
    </div>

    <!-- Amount in Words -->
    <div style="background:#f0f4f8;border-left:4px solid #1a2e4a;padding:10px 16px;margin-bottom:12px;font-size:11px;color:#1a2e4a;">
      <div style="font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;margin-bottom:3px;">Total Amount in Words</div>
      <em style="font-weight:600;">${numberToWords(totalIncVat)}</em>
    </div>

    <!-- Mode of Payment -->
    <div style="border:1px solid #d1d5db;padding:9px 16px;margin-bottom:20px;font-size:11px;color:#1a2e4a;">
      <strong>Mode of Payment:</strong> ${paymentMethod || 'N/A'}
    </div>

    <!-- Footer -->
    <div style="border-top:1px solid #d1d5db;padding-top:12px;text-align:center;color:#9ca3af;font-size:9px;letter-spacing:0.5px;">
      This is a computer-generated invoice. &nbsp;|&nbsp; Weehena Farm &nbsp;|&nbsp; Thank you for your business.
    </div>

  </div>
</div>
</body>
</html>`

    } else {
      // ---- ORIGINAL RECEIPT EMAIL TEMPLATE (unchanged) ----
      const orderItemsHtml = (orderItems || [])
        .map(
          (item) => `
              <tr>
              <td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">${item.productName}</td>
              <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: right;">${item.quantity}</td>
              <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: right;">${item.price}</td>
              <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: right; font-weight: 600;">${item.total}</td>
              </tr>`
        )
        .join("")

      emailSubject = `Receipt ${receiptNo} - Order ${orderDisplayId}`
      emailText = `Receipt ${receiptNo} for Order ${orderDisplayId}\nTotal Amount: ${totalAmount}\n\nThank you for your business!`
      emailHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { text-align: center; border-bottom: 2px solid #e44d26; padding-bottom: 20px; margin-bottom: 20px; }
            .company-name { font-size: 24px; font-weight: bold; color: #e44d26; }
            table { width: 100%; border-collapse: collapse; margin: 20px 0; }
            th { background-color: #f8f9fa; text-align: left; padding: 12px; border-bottom: 2px solid #dee2e6; }
            td { padding: 12px; border-bottom: 1px solid #dee2e6; }
            .total-row { font-weight: bold; background-color: #f8f9fa; }
            .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #dee2e6; text-align: center; color: #6c757d; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <div class="company-name">WEEHENA FARM</div>
              <div style="color: #666; margin: 5px 0;">A Taste with Quality</div>
              <div style="font-size: 20px; margin: 10px 0;">SALES RECEIPT</div>
            </div>
            <div style="margin-bottom: 20px;">
              <h3>ORDER DETAILS</h3>
              <p><strong>Order ID:</strong> ${orderDisplayId}<br>
              <strong>Receipt No:</strong> ${receiptNo || 'N/A'}<br>
              <strong>Date:</strong> ${orderDate || new Date().toLocaleDateString()}<br>
              <strong>Payment Method:</strong> ${paymentMethod || 'N/A'}</p>
            </div>
            <div style="margin-bottom: 20px;">
              <h3>BILL TO</h3>
              <p><strong>${customerName}</strong><br>
              <strong>Sales Rep:</strong> ${salesRepName || 'N/A'}<br>
              ${vehicleNumber ? `<strong>Vehicle:</strong> ${vehicleNumber}` : ''}</p>
            </div>
            <h3>ORDER ITEMS</h3>
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th style="text-align: right;">Qty</th>
                  <th style="text-align: right;">Price</th>
                  <th style="text-align: right;">Amount</th>
                </tr>
              </thead>
              <tbody>${orderItemsHtml}</tbody>
              <tfoot>
                <tr class="total-row">
                  <td colspan="3" style="text-align: right;">GRAND TOTAL:</td>
                  <td style="text-align: right;">${totalAmount}</td>
                </tr>
              </tfoot>
            </table>
            <div class="footer">
              <p>Thank you for your business!</p>
              <p>Weehena Farm - Quality Poultry Products</p>
            </div>
          </div>
        </body>
        </html>`
    }

    // --- SEND EMAIL ---
    let messageId: string;

    // Single AWS SES send for all email types
    console.log("Creating AWS SES transporter...");
    const transporter = nodemailer.createTransport({
      host: `email-smtp.${AWS_REGION}.amazonaws.com`,
      port: 587,
      secure: false,
      auth: {
        user: SES_SMTP_USERNAME,
        pass: SES_SMTP_PASSWORD,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });

    console.log("Verifying SMTP connection...");
    try {
      await transporter.verify();
      console.log("SMTP connection verified successfully");
    } catch (verifyError) {
      let errorMessage = "SMTP connection failed";
      if (verifyError.code === "EAUTH") {
        errorMessage = "AWS SES SMTP authentication failed. Check your SMTP credentials.";
      } else if (verifyError.code === "ECONNECTION") {
        errorMessage = "Could not connect to AWS SES. Check your region and network.";
      } else {
        errorMessage = `SMTP error: ${verifyError.message}`;
      }
      throw new Error(errorMessage);
    }

    const info = await transporter.sendMail({
      from: `Weehena Farm <${FROM_EMAIL}>`,
      to: customerEmail,
      subject: emailSubject,
      html: emailHtml,
      text: emailText,
    });

    console.log("Email sent successfully:", info.messageId);
    messageId = info.messageId;

    return new Response(
      JSON.stringify({
        success: true,
        message: emailType === 'tax_invoice' ? "Tax invoice email sent successfully." : "Receipt email sent successfully.",
        messageId: messageId
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      }
    );

  } catch (err) {
    console.error("Fatal error in send-receipt-email:", err);
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorDetails = err instanceof Error && err.stack ? err.stack : "No stack trace available";

    console.error("Error details:", errorDetails);

    return new Response(
      JSON.stringify({
        success: false,
        error: errorMessage,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      }
    );
  }
});