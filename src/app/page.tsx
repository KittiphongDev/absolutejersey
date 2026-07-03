"use client";
import { useState, useCallback, FormEvent } from "react";
import Image from "next/image";

interface JerseyItem { color: string; size: string; generation: string; customName: string; number: string; faculty: string; isSeparate: boolean; separateBy: string; separateStatus: string; trackingId: string; }
interface SearchResult { name: string; orderId: string; }
interface VerifiedOrder { name: string; orderId: string; faculty: string; year: string; quantity: string; contact: string; deliveryStatus: string; trackingId: string; jerseys: JerseyItem[]; }
interface SearchResponse { results: SearchResult[]; total: number; query: string; error?: string; }
interface OrderResponse { order?: VerifiedOrder; error?: string; }
interface DeliveryForm { recipientName: string; phone: string; address: string; contactInfo: string; }
interface PaymentForm { date: string; time: string; }

export default function HomePage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searchedQuery, setSearchedQuery] = useState("");
  const [hasSearched, setHasSearched] = useState(false);
  const [modalOrder, setModalOrder] = useState<SearchResult | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [modalError, setModalError] = useState("");
  const [modalLoading, setModalLoading] = useState(false);
  const [verifiedOrder, setVerifiedOrder] = useState<VerifiedOrder | null>(null);
  const [selectedJersey, setSelectedJersey] = useState<{ jersey: JerseyItem; index: number } | null>(null);
  const [sepStep, setSepStep] = useState<null | "select" | "form" | "payment">(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [deliveryForm, setDeliveryForm] = useState<DeliveryForm>({ recipientName: "", phone: "", address: "", contactInfo: "" });
  const [paymentForm, setPaymentForm] = useState<PaymentForm>({ date: "", time: "" });
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [slipPreview, setSlipPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [showSuccess, setShowSuccess] = useState(false);

  const handleSearch = useCallback(async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;
    setLoading(true); setError(""); setResults(null); setVerifiedOrder(null);
    setSearchedQuery(query.trim()); setHasSearched(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`);
      const data: SearchResponse = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to search");
      setResults(data.results);
    } catch (err) { setError(err instanceof Error ? err.message : "An unexpected error occurred"); }
    finally { setLoading(false); }
  }, [query]);

  const handleOrderClick = (order: SearchResult) => { setModalOrder(order); setEmailInput(""); setModalError(""); };
  const handleCloseModal = () => { setModalOrder(null); setEmailInput(""); setModalError(""); setModalLoading(false); };
  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalOrder || !emailInput.trim()) return;
    setModalLoading(true); setModalError("");
    try {
      const res = await fetch("/api/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: modalOrder.orderId, email: emailInput.trim() }) });
      const data: OrderResponse = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification failed");
      if (data.order) { setVerifiedOrder(data.order); setResults(null); handleCloseModal(); }
    } catch (err) { setModalError(err instanceof Error ? err.message : "Verification failed"); }
    finally { setModalLoading(false); }
  };

  const handleBackToResults = () => {
    setVerifiedOrder(null);
    if (searchedQuery) {
      setQuery(searchedQuery);
      (async () => { setLoading(true); try { const res = await fetch(`/api/search?q=${encodeURIComponent(searchedQuery)}`); const data: SearchResponse = await res.json(); if (res.ok) setResults(data.results); } catch { } finally { setLoading(false); } })();
    }
  };

  const openJerseyDetail = (jersey: JerseyItem, index: number) => { setSelectedJersey({ jersey, index }); setSepStep(null); setSubmitError(""); };
  const closeJerseyDetail = () => { setSelectedJersey(null); setSepStep(null); setSelectedIndices([]); setDeliveryForm({ recipientName: "", phone: "", address: "", contactInfo: "" }); setPaymentForm({ date: "", time: "" }); setSlipFile(null); setSlipPreview(null); setSubmitError(""); };

  const handleStartSepDelivery = () => {
    if (!selectedJersey || !verifiedOrder) return;
    // Pre-select current jersey, show selection step
    setSelectedIndices([selectedJersey.index]);
    setSepStep("select");
    setSubmitError("");
  };

  const toggleShirtSelection = (idx: number) => {
    if (!selectedJersey || idx === selectedJersey.index) return; // can't uncheck the initiating shirt
    setSelectedIndices((prev) => prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]);
  };

  const handleSelectNext = () => { setSepStep("form"); setSubmitError(""); };

  const handleDeliveryFormNext = (e: FormEvent) => {
    e.preventDefault();
    if (!deliveryForm.recipientName || !deliveryForm.phone || !deliveryForm.address || !deliveryForm.contactInfo) { setSubmitError("กรุณากรอกข้อมูลให้ครบทุกช่อง"); return; }
    setSepStep("payment"); setSubmitError("");
  };

  const handleSlipChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setSubmitError("ภาพสลิปต้องมีขนาดไม่เกิน 10 MB"); return; }
    setSlipFile(file); setSubmitError("");
    const reader = new FileReader();
    reader.onload = (ev) => setSlipPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handleSubmitSepDelivery = async (e: FormEvent) => {
    e.preventDefault();
    if (!slipFile || !paymentForm.date || !paymentForm.time || !verifiedOrder) { setSubmitError("กรุณากรอกข้อมูลและอัปโหลดสลิปให้ครบ"); return; }
    setSubmitting(true); setSubmitError("");

    const allInfo = selectedIndices.map((idx) => {
      const j = verifiedOrder.jerseys[idx];
      return `#${idx + 1}: ${[j.color, j.size, j.generation, j.customName, j.number, j.faculty].filter(Boolean).join(" | ")}`;
    }).join("\n");

    const fd = new FormData();
    fd.append("orderId", verifiedOrder.orderId);
    fd.append("jerseyIndices", JSON.stringify(selectedIndices));
    fd.append("jerseyInfo", allInfo);
    fd.append("orderName", verifiedOrder.name);
    fd.append("recipientName", deliveryForm.recipientName);
    fd.append("phone", deliveryForm.phone);
    fd.append("address", deliveryForm.address);
    fd.append("contactInfo", deliveryForm.contactInfo);
    fd.append("transferDate", paymentForm.date);
    fd.append("transferTime", paymentForm.time);
    fd.append("slip", slipFile);

    try {
      const res = await fetch("/api/separate-delivery", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Submission failed");
      // Mark selected jerseys as separated locally
      setVerifiedOrder((prev) => {
        if (!prev) return prev;
        const updated = { ...prev, jerseys: prev.jerseys.map((j, i) => selectedIndices.includes(i) ? { ...j, isSeparate: true, separateBy: deliveryForm.recipientName, separateStatus: "กำลังจัดเตรียมสินค้า", trackingId: "" } : j) };
        return updated;
      });
      setShowSuccess(true); closeJerseyDetail();
    } catch (err) { setSubmitError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด"); }
    finally { setSubmitting(false); }
  };

  const getColorClass = (color: string): string => {
    const c = color.toLowerCase();
    if (c.includes("blue") || color.includes("🩵")) return "color-blue";
    if (c.includes("pink") || color.includes("💖")) return "color-pink";
    if (c.includes("white") || c.includes("ขาว") || color.includes("🤍")) return "color-white";
    if (c.includes("black") || c.includes("ดำ") || color.includes("🖤")) return "color-black";
    return "color-blue";
  };
  const getStatusColor = (status: string): string => {
    if (status.includes("จัดส่งแล้ว") || status.includes("สำเร็จ")) return "status-success";
    if (status.includes("กำลัง")) return "status-pending";
    return "status-default";
  };

  /** Mask a name for privacy: show leading chars, rest as asterisks */
  const maskName = (name: string): string => {
    if (!name) return "";
    const words = name.trim().split(/\s+/);
    const isSingleWord = words.length === 1;
    return words.map((word) => {
      if (word.length <= 1) return word;
      // Show 2 chars if it's a single-word name, 1 char if multi-word
      const show = isSingleWord ? Math.min(2, word.length) : 1;
      return word.slice(0, show) + "*".repeat(word.length - show);
    }).join(" ");
  };

  return (
    <>
      <div className="paper-bg" /><div className="paper-crumple" />
      <div className="corner-decor corner-decor--tl" /><div className="corner-decor corner-decor--br" />
      <main className="page-wrapper">
        <div className="search-container">
          <div className="brand-section">
            <div className="brand-logo"><Image src="/img/finaldraft.svg" alt="Absolute Jersey Logo" width={160} height={160} priority /></div>
            <h1 className="brand-title">Absolute Jersey</h1><div className="brand-divider" /><p className="brand-subtitle">Order Lookup</p>
          </div>
          <form onSubmit={handleSearch} className="search-box" id="search-form">
            <div className="search-input-wrapper">
              <input id="search-input" type="text" className="search-input" placeholder="พิมพ์รหัสออร์เดอร์ / Enter your Order ID..." value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoFocus />
              <span className="search-icon"><svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg></span>
            </div>
            <button id="search-btn" type="submit" className="search-btn" disabled={loading || !query.trim()}>{loading ? "Searching..." : "Search Orders"}</button>
          </form>
          <p className="search-hint">กรุณาพิมพ์รหัสออร์เดอร์ของคุณเพื่อค้นหา</p>
        </div>
        {loading && (<div className="loading-container"><div className="loading-spinner" /><span className="loading-text">Searching for &ldquo;{searchedQuery}&rdquo;...</span></div>)}
        {error && !loading && (<div className="results-section"><div className="error-state"><div className="error-icon">⚠</div><p className="error-text">{error}</p><p className="error-hint">Please try again or check your connection</p></div></div>)}
        {results && !loading && !verifiedOrder && (
          <div className="results-section" id="results-section">
            <div className="results-header"><span className="results-count">Found <span>{results.length}</span> {results.length === 1 ? "order" : "orders"}</span><span className="results-query">for &ldquo;<em>{searchedQuery}</em>&rdquo;</span></div>
            {results.length > 0 ? (
              <div className="results-list" id="results-list">
                {results.map((order, idx) => (
                  <div className="order-card clickable" key={`${order.orderId}-${idx}`} onClick={() => handleOrderClick(order)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") handleOrderClick(order); }}>
                    <div className="order-card-row"><div className="order-card-top"><span className="order-name">{order.name}</span><span className="order-id-badge"><span className="label">Order</span>#{order.orderId}</span></div><span className="order-card-arrow">→</span></div>
                  </div>
                ))}
              </div>
            ) : (<div className="empty-state"><div className="empty-icon">✦</div><h3 className="empty-title">No orders found</h3><p className="empty-desc">ไม่พบออร์เดอร์ &ldquo;{searchedQuery}&rdquo;<br />กรุณาตรวจสอบเลขออเดอร์แล้วลองใหม่อีกครั้ง</p></div>)}
          </div>
        )}
        {verifiedOrder && !loading && (
          <div className="order-detail-panel">
            <button className="detail-back-btn" onClick={handleBackToResults} type="button">← ย้อนกลับ</button>
            <div className="detail-header"><span className="detail-name">{verifiedOrder.name}</span><span className="order-id-badge"><span className="label">Order</span>#{verifiedOrder.orderId}</span></div>
            <div className="detail-tags">{verifiedOrder.quantity && (<span className="order-detail-tag"><span className="tag-label">✦</span><span className="tag-value">{verifiedOrder.quantity}</span></span>)}</div>
            {verifiedOrder.jerseys.length > 0 && (<>
              <div className="detail-jersey-title">Jersey Details ({verifiedOrder.jerseys.length})</div>
              <div className="jersey-list">
                {verifiedOrder.jerseys.map((jersey, jIdx) => (
                  <div className="jersey-item clickable" key={`jersey-${jIdx}`} onClick={() => openJerseyDetail(jersey, jIdx)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") openJerseyDetail(jersey, jIdx); }}>
                    <div className="jersey-number">{jIdx + 1}</div>
                    <div className="jersey-info">
                      {jersey.color && (<span className={`jersey-chip ${getColorClass(jersey.color)}`}>{jersey.color.replace(/🩵|💖|🤍|🖤/g, "").trim()}</span>)}
                      {jersey.size && (<span className="jersey-chip size">{jersey.size.replace(/\s*\(.*?\)/g, "").trim()}</span>)}
                      {jersey.generation && (<span className="jersey-chip size">{jersey.generation}</span>)}
                      {jersey.customName && (<span className="jersey-chip name">{jersey.customName}</span>)}
                      {jersey.number && (<span className="jersey-chip size">{jersey.number}</span>)}
                      {jersey.faculty && (<span className="jersey-chip faculty">{jersey.faculty}</span>)}
                      {jersey.isSeparate && (<span className="jersey-chip separate-badge">📦 จัดส่งแยก{jersey.separateBy ? ` โดย ${maskName(jersey.separateBy)}` : ""}</span>)}
                    </div>
                    <span className="order-card-arrow">→</span>
                  </div>
                ))}
              </div>
            </>)}
          </div>
        )}
        {!hasSearched && !loading && (<div className="results-section initial-hint"><p>Search your order to see jersey details</p></div>)}
      </main>

      {/* EMAIL VERIFICATION MODAL */}
      {modalOrder && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) handleCloseModal(); }}>
          <div className="modal-box">
            <button className="modal-close" onClick={handleCloseModal} type="button" aria-label="Close">✕</button>
            <h2 className="modal-title">ยืนยันตัวตน</h2><p className="modal-subtitle">กรุณากรอกอีเมลที่ใช้สั่งซื้อเพื่อดูรายละเอียด</p>
            <div className="modal-order-info"><span className="modal-order-name">{modalOrder.name}</span><span className="modal-order-id">#{modalOrder.orderId}</span></div>
            <form onSubmit={handleVerifyEmail}>
              <input type="email" className="modal-input" placeholder="อีเมลที่ใช้สั่งซื้อ / Your email..." value={emailInput} onChange={(e) => setEmailInput(e.target.value)} autoComplete="email" autoFocus required />
              <div className="modal-error">{modalError}</div>
              <button type="submit" className="modal-submit" disabled={modalLoading || !emailInput.trim()}>{modalLoading ? "Verifying..." : "ยืนยัน / Verify"}</button>
            </form>
          </div>
        </div>
      )}

      {/* JERSEY DETAIL MODAL */}
      {selectedJersey && verifiedOrder && !sepStep && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) closeJerseyDetail(); }}>
          <div className="modal-box jersey-detail-box">
            <button className="modal-close" onClick={closeJerseyDetail} type="button" aria-label="Close">✕</button>
            <div className={`status-badge ${getStatusColor(selectedJersey.jersey.isSeparate ? (selectedJersey.jersey.separateStatus || "กำลังจัดเตรียมสินค้า") : (verifiedOrder.deliveryStatus || "กำลังจัดเตรียมสินค้า"))}`}>
              <span className="status-dot" />
              {selectedJersey.jersey.isSeparate ? (selectedJersey.jersey.separateStatus || "กำลังจัดเตรียมสินค้า") : (verifiedOrder.deliveryStatus || "กำลังจัดเตรียมสินค้า")}
            </div>
            <h2 className="modal-title">เสื้อตัวที่ {selectedJersey.index + 1}</h2>
            {(() => {
              const currentStatus = selectedJersey.jersey.isSeparate ? (selectedJersey.jersey.separateStatus || "กำลังจัดเตรียมสินค้า") : (verifiedOrder.deliveryStatus || "กำลังจัดเตรียมสินค้า");
              const trackingNum = selectedJersey.jersey.isSeparate ? selectedJersey.jersey.trackingId : verifiedOrder.trackingId;
              const isDelivered = currentStatus.includes("จัดส่งแล้ว");
              return (
                <>
                  {isDelivered && trackingNum && (
                    trackingNum === "OB4761" ? (
                      <div className="tracking-row tracking-pending">
                        <span className="tracking-label">Tracking</span>
                        <span className="tracking-pending-text">รอเพิ่มเลขพัสดุ</span>
                      </div>
                    ) : (
                      <div className="tracking-row">
                        <div className="tracking-info">
                          <span className="tracking-label">Tracking</span>
                          <span className="tracking-number">{trackingNum}</span>
                        </div>
                        <span className="tracking-carrier">จัดส่งโดยไปรษณีย์ไทย</span>
                      </div>
                    )
                  )}
                </>
              );
            })()}
            <div className="jersey-detail-grid">
              {selectedJersey.jersey.color && (<div className="jersey-detail-row"><span className="jersey-detail-label">สี</span><span className="jersey-detail-value">{selectedJersey.jersey.color.replace(/🩵|💖|🤍|🖤/g, "").trim()}</span></div>)}
              {selectedJersey.jersey.size && (<div className="jersey-detail-row"><span className="jersey-detail-label">ไซส์</span><span className="jersey-detail-value">{selectedJersey.jersey.size.replace(/\s*\(.*?\)/g, "").trim()}</span></div>)}
              {selectedJersey.jersey.generation && (<div className="jersey-detail-row"><span className="jersey-detail-label">เลขที่อกขวา</span><span className="jersey-detail-value">{selectedJersey.jersey.generation}</span></div>)}
              {selectedJersey.jersey.customName && (<div className="jersey-detail-row"><span className="jersey-detail-label">ชื่อบนเสื้อ</span><span className="jersey-detail-value">{selectedJersey.jersey.customName}</span></div>)}
              {selectedJersey.jersey.number && (<div className="jersey-detail-row"><span className="jersey-detail-label">เลขบนเสื้อ</span><span className="jersey-detail-value">{selectedJersey.jersey.number}</span></div>)}
              {selectedJersey.jersey.faculty && (<div className="jersey-detail-row"><span className="jersey-detail-label">คำใต้เลข</span><span className="jersey-detail-value">{selectedJersey.jersey.faculty}</span></div>)}
            </div>
            {verifiedOrder.jerseys.length > 1 && !selectedJersey.jersey.isSeparate && !(verifiedOrder.deliveryStatus || "").includes("จัดส่งแล้ว") && (
              <button className="sep-delivery-btn" onClick={handleStartSepDelivery} type="button">📦 จัดส่งแยก</button>
            )}
            {selectedJersey.jersey.isSeparate && (
              <div className="sep-already-badge">✓ จัดส่งแยกแล้ว{selectedJersey.jersey.separateBy ? ` โดย ${maskName(selectedJersey.jersey.separateBy)}` : ""}</div>
            )}
          </div>
        </div>
      )}

      {/* SHIRT SELECTION STEP */}
      {sepStep === "select" && selectedJersey && verifiedOrder && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) { setSepStep(null); } }}>
          <div className="modal-box">
            <button className="modal-close" onClick={() => setSepStep(null)} type="button" aria-label="Close">✕</button>
            <h2 className="modal-title">เลือกเสื้อที่ต้องการจัดส่งแยก</h2>
            <p className="modal-subtitle">เลือกเสื้อเพิ่มเติมได้ หรือกด &quot;ถัดไป&quot; เพื่อจัดส่งแยกเสื้อที่เลือก</p>
            <div className="shirt-select-list">
              {verifiedOrder.jerseys.map((j, idx) => {
                const isInitiator = idx === selectedJersey.index;
                const isSelected = selectedIndices.includes(idx);
                const disabled = j.isSeparate && !isInitiator;
                return (
                  <label key={idx} className={`shirt-select-item ${isSelected ? "selected" : ""} ${disabled ? "disabled" : ""}`}>
                    <input type="checkbox" checked={isSelected} onChange={() => toggleShirtSelection(idx)} disabled={isInitiator || disabled} />
                    <span className="shirt-select-num">{idx + 1}</span>
                    <span className="shirt-select-info">
                      {[j.color?.replace(/🩵|💖|🤍|🖤/g, "").trim(), j.size?.replace(/\s*\(.*?\)/g, "").trim(), j.customName].filter(Boolean).join(" • ")}
                    </span>
                    {isInitiator && <span className="shirt-select-tag">เสื้อหลัก</span>}
                    {j.isSeparate && !isInitiator && <span className="shirt-select-tag done">จัดส่งแยกแล้ว</span>}
                  </label>
                );
              })}
            </div>
            <button className="modal-submit" onClick={handleSelectNext} type="button">ถัดไป → ({selectedIndices.length} ตัว)</button>
          </div>
        </div>
      )}

      {/* DELIVERY FORM STEP */}
      {sepStep === "form" && selectedJersey && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) { setSepStep("select"); } }}>
          <div className="modal-box">
            <button className="modal-close" onClick={() => setSepStep("select")} type="button" aria-label="Back">←</button>
            <h2 className="modal-title">จัดส่งแยก — ข้อมูลผู้รับ</h2>
            <p className="modal-subtitle">เสื้อ {selectedIndices.map((i) => i + 1).join(", ")} ({selectedIndices.length} ตัว)</p>
            <form onSubmit={handleDeliveryFormNext}>
              <input className="modal-input" placeholder="ชื่อผู้รับ" value={deliveryForm.recipientName} onChange={(e) => setDeliveryForm(p => ({ ...p, recipientName: e.target.value }))} required />
              <input className="modal-input" placeholder="เบอร์โทรศัพท์" type="tel" value={deliveryForm.phone} onChange={(e) => setDeliveryForm(p => ({ ...p, phone: e.target.value }))} required />
              <textarea className="modal-input modal-textarea" placeholder="ที่อยู่สำหรับการจัดส่ง" value={deliveryForm.address} onChange={(e) => setDeliveryForm(p => ({ ...p, address: e.target.value }))} required rows={3} />
              <input className="modal-input" placeholder="ช่องทางการติดต่อ (IG, FB, Line ID)" value={deliveryForm.contactInfo} onChange={(e) => setDeliveryForm(p => ({ ...p, contactInfo: e.target.value }))} required />
              <div className="modal-error">{submitError}</div>
              <button type="submit" className="modal-submit">ถัดไป →</button>
            </form>
          </div>
        </div>
      )}

      {/* PAYMENT STEP */}
      {sepStep === "payment" && selectedJersey && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) { setSepStep("form"); } }}>
          <div className="modal-box">
            <button className="modal-close" onClick={() => setSepStep("form")} type="button" aria-label="Back">←</button>
            <h2 className="modal-title">จัดส่งแยก — ข้อมูลการโอน</h2>
            <p className="modal-subtitle">อัปโหลดภาพสลิปและกรอกข้อมูลการโอนเงิน</p>

            <div className="bank-account-box">
              <Image src="/img/bank_acc.jpg" alt="Bank Account Details" width={400} height={200} className="bank-acc-img" />
              <a href="/img/bank_acc.jpg" download className="bank-download-btn">ดาวน์โหลดรูปภาพเพื่อสแกนจ่าย</a>
            </div>

            <form onSubmit={handleSubmitSepDelivery}>
              <div className="slip-upload-area">
                {slipPreview ? (
                  <div className="slip-preview-wrap">
                    <img src={slipPreview} alt="Slip preview" className="slip-preview-img" />
                    <label className="slip-reselect-btn">เลือกภาพใหม่<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" onChange={handleSlipChange} hidden /></label>
                  </div>
                ) : (
                  <label className="slip-dropzone">
                    <span className="slip-dropzone-icon">📎</span><span className="slip-dropzone-text">อัปโหลดภาพสลิป</span><span className="slip-dropzone-hint">JPG, PNG, WebP — ไม่เกิน 10 MB</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" onChange={handleSlipChange} hidden />
                  </label>
                )}
              </div>
              <div>
                <label className="input-label">วันที่โอน (Transfer Date)</label>
                <input className="modal-input" placeholder="วันที่โอน" type="date" value={paymentForm.date} onChange={(e) => setPaymentForm(p => ({ ...p, date: e.target.value }))} required />
              </div>
              <div>
                <label className="input-label">เวลาที่โอน (Transfer Time)</label>
                <input className="modal-input" placeholder="เวลาที่โอน" type="time" value={paymentForm.time} onChange={(e) => setPaymentForm(p => ({ ...p, time: e.target.value }))} required />
              </div>
              <div className="modal-error">{submitError}</div>
              <button type="submit" className="modal-submit" disabled={submitting || !slipFile}>{submitting ? "กำลังส่ง..." : "ยืนยันการจัดส่งแยก"}</button>
            </form>
          </div>
        </div>
      )}

      {/* SUCCESS POPUP */}
      {showSuccess && (
        <div className="modal-overlay" onClick={() => setShowSuccess(false)}>
          <div className="modal-box success-box" onClick={(e) => e.stopPropagation()}>
            <div className="success-icon">✓</div>
            <h2 className="modal-title" style={{ textAlign: "center" }}>สำเร็จ!</h2>
            <p className="modal-subtitle" style={{ textAlign: "center" }}>บันทึกข้อมูลจัดส่งแยกเรียบร้อยแล้ว</p>
            <button className="modal-submit" onClick={() => setShowSuccess(false)} type="button">ปิด</button>
          </div>
        </div>
      )}

      <footer className="footer"><p>© 2026 <strong>Absolute Jersey</strong> — All rights reserved</p></footer>
    </>
  );
}
