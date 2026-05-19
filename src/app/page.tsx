"use client";

import { useState, useCallback, FormEvent } from "react";
import Image from "next/image";

// ===== TYPES =====

interface JerseyItem {
  color: string;
  size: string;
  generation: string;
  customName: string;
  number: string;
  faculty: string;
}

// Search result: only name + orderId (no details)
interface SearchResult {
  name: string;
  orderId: string;
}

// Full order after email verification
interface VerifiedOrder {
  name: string;
  orderId: string;
  faculty: string;
  year: string;
  quantity: string;
  contact: string;
  jerseys: JerseyItem[];
}

interface SearchResponse {
  results: SearchResult[];
  total: number;
  query: string;
  error?: string;
}

interface OrderResponse {
  order?: VerifiedOrder;
  error?: string;
}

// ===== COMPONENT =====

export default function HomePage() {
  // Search state
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searchedQuery, setSearchedQuery] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  // Modal state (email verification)
  const [modalOrder, setModalOrder] = useState<SearchResult | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [modalError, setModalError] = useState("");
  const [modalLoading, setModalLoading] = useState(false);

  // Verified order detail state
  const [verifiedOrder, setVerifiedOrder] = useState<VerifiedOrder | null>(null);

  // ===== SEARCH =====
  const handleSearch = useCallback(
    async (e?: FormEvent) => {
      if (e) e.preventDefault();
      if (!query.trim()) return;

      setLoading(true);
      setError("");
      setResults(null);
      setVerifiedOrder(null);
      setSearchedQuery(query.trim());
      setHasSearched(true);

      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(query.trim())}`
        );
        const data: SearchResponse = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Failed to search");
        }

        setResults(data.results);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "An unexpected error occurred"
        );
      } finally {
        setLoading(false);
      }
    },
    [query]
  );

  // ===== OPEN MODAL =====
  const handleOrderClick = (order: SearchResult) => {
    setModalOrder(order);
    setEmailInput("");
    setModalError("");
  };

  // ===== CLOSE MODAL =====
  const handleCloseModal = () => {
    setModalOrder(null);
    setEmailInput("");
    setModalError("");
    setModalLoading(false);
  };

  // ===== VERIFY EMAIL =====
  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalOrder || !emailInput.trim()) return;

    setModalLoading(true);
    setModalError("");

    try {
      const res = await fetch("/api/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: modalOrder.orderId,
          email: emailInput.trim(),
        }),
      });

      const data: OrderResponse = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Verification failed");
      }

      if (data.order) {
        setVerifiedOrder(data.order);
        setResults(null); // hide search results
        handleCloseModal();
      }
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "Verification failed"
      );
    } finally {
      setModalLoading(false);
    }
  };

  // ===== BACK TO RESULTS =====
  const handleBackToResults = () => {
    setVerifiedOrder(null);
    // Re-trigger search to show results again
    if (searchedQuery) {
      setQuery(searchedQuery);
      // Manually re-fetch
      (async () => {
        setLoading(true);
        try {
          const res = await fetch(
            `/api/search?q=${encodeURIComponent(searchedQuery)}`
          );
          const data: SearchResponse = await res.json();
          if (res.ok) setResults(data.results);
        } catch {
          // silent
        } finally {
          setLoading(false);
        }
      })();
    }
  };

  // ===== COLOR HELPER =====
  const getColorClass = (color: string): string => {
    if (color.toLowerCase().includes("blue") || color.includes("🩵"))
      return "color-blue";
    if (color.toLowerCase().includes("pink") || color.includes("💖"))
      return "color-pink";
    return "color-blue";
  };

  return (
    <>
      {/* Paper texture background */}
      <div className="paper-bg" />
      <div className="paper-crumple" />

      {/* Decorative corners */}
      <div className="corner-decor corner-decor--tl" />
      <div className="corner-decor corner-decor--br" />

      <main className="page-wrapper">
        {/* Brand Section */}
        <div className="search-container">
          <div className="brand-section">
            <div className="brand-logo">
              <Image
                src="/img/finaldraft.svg"
                alt="Absolute Jersey Logo"
                width={160}
                height={160}
                priority
              />
            </div>
            <h1 className="brand-title">Absolute Jersey</h1>
            <div className="brand-divider" />
            <p className="brand-subtitle">Order Lookup</p>
          </div>

          {/* Search Form */}
          <form
            onSubmit={handleSearch}
            className="search-box"
            id="search-form"
          >
            <div className="search-input-wrapper">
              <input
                id="search-input"
                type="text"
                className="search-input"
                placeholder="พิมพ์ชื่อ นามสกุล / Enter your full name..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
                autoFocus
              />
              <span className="search-icon">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
            </div>
            <button
              id="search-btn"
              type="submit"
              className="search-btn"
              disabled={loading || !query.trim()}
            >
              {loading ? "Searching..." : "Search Orders"}
            </button>
          </form>
          <p className="search-hint">
            กรุณาพิมพ์ชื่อ และนามสกุลให้ถูกต้องตามแบบฟอร์มสั่งซื้อ เพื่อค้นหา
          </p>
        </div>

        {/* Loading */}
        {loading && (
          <div className="loading-container">
            <div className="loading-spinner" />
            <span className="loading-text">
              Searching for &ldquo;{searchedQuery}&rdquo;...
            </span>
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <div className="results-section">
            <div className="error-state">
              <div className="error-icon">⚠</div>
              <p className="error-text">{error}</p>
              <p className="error-hint">
                Please try again or check your connection
              </p>
            </div>
          </div>
        )}

        {/* ===== SEARCH RESULTS: Only name + order ID (clickable) ===== */}
        {results && !loading && !verifiedOrder && (
          <div className="results-section" id="results-section">
            <div className="results-header">
              <span className="results-count">
                Found <span>{results.length}</span>{" "}
                {results.length === 1 ? "order" : "orders"}
              </span>
              <span className="results-query">
                for &ldquo;<em>{searchedQuery}</em>&rdquo;
              </span>
            </div>

            {results.length > 0 ? (
              <div className="results-list" id="results-list">
                {results.map((order, idx) => (
                  <div
                    className="order-card clickable"
                    key={`${order.orderId}-${idx}`}
                    id={`order-${order.orderId}`}
                    onClick={() => handleOrderClick(order)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleOrderClick(order);
                    }}
                  >
                    <div className="order-card-row">
                      <div className="order-card-top">
                        <span className="order-name">{order.name}</span>
                        <span className="order-id-badge">
                          <span className="label">Order</span>
                          #{order.orderId}
                        </span>
                      </div>
                      <span className="order-card-arrow">→</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">✦</div>
                <h3 className="empty-title">No orders found</h3>
                <p className="empty-desc">
                  ไม่พบออร์เดอร์ &ldquo;{searchedQuery}&rdquo;
                  <br />
                  กรุณาตรวจสอบการสะกด
                </p>
              </div>
            )}
          </div>
        )}

        {/* ===== VERIFIED ORDER DETAILS (after email check) ===== */}
        {verifiedOrder && !loading && (
          <div className="order-detail-panel">
            <button
              className="detail-back-btn"
              onClick={handleBackToResults}
              type="button"
            >
              ← ย้อนกลับ
            </button>

            <div className="detail-header">
              <span className="detail-name">{verifiedOrder.name}</span>
              <span className="order-id-badge">
                <span className="label">Order</span>
                #{verifiedOrder.orderId}
              </span>
            </div>

            <div className="detail-tags">
              {/* {verifiedOrder.faculty && (
                <span className="order-detail-tag">
                  <span className="tag-label">🎓</span>
                  <span className="tag-value">{verifiedOrder.faculty}</span>
                </span>
              )} */}
              {/* {verifiedOrder.year && (
                <span className="order-detail-tag">
                  <span className="tag-label">📅</span>
                  <span className="tag-value">Year {verifiedOrder.year}</span>
                </span>
              )} */}
              {verifiedOrder.quantity && (
                <span className="order-detail-tag">
                  <span className="tag-label">✦</span>
                  <span className="tag-value">{verifiedOrder.quantity}</span>
                </span>
              )}
              {/* {verifiedOrder.contact && (
                <span className="order-detail-tag">
                  <span className="tag-label">💬</span>
                  <span className="tag-value">{verifiedOrder.contact}</span>
                </span>
              )} */}
            </div>

            {verifiedOrder.jerseys.length > 0 && (
              <>
                <div className="detail-jersey-title">
                  Jersey Details ({verifiedOrder.jerseys.length})
                </div>
                <div className="jersey-list">
                  {verifiedOrder.jerseys.map((jersey, jIdx) => (
                    <div className="jersey-item" key={`jersey-${jIdx}`}>
                      <div className="jersey-number">{jIdx + 1}</div>
                      <div className="jersey-info">
                        {jersey.color && (
                          <span
                            className={`jersey-chip ${getColorClass(jersey.color)}`}
                          >
                            {jersey.color.replace(/🩵|💖/g, "").trim()}
                          </span>
                        )}
                        {jersey.size && (
                          <span className="jersey-chip size">
                            {jersey.size}
                          </span>
                        )}
                        {jersey.generation && (
                          <span className="jersey-chip size">
                            {jersey.generation}
                          </span>
                        )}
                        {jersey.customName && (
                          <span className="jersey-chip name">
                            {jersey.customName}
                          </span>
                        )}
                        {jersey.number && (
                          <span className="jersey-chip size">
                            #{jersey.number}
                          </span>
                        )}
                        {jersey.faculty && (
                          <span className="jersey-chip faculty">
                            {jersey.faculty}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Initial state hint */}
        {!hasSearched && !loading && (
          <div className="results-section initial-hint">
            <p>Search your order to see jersey details</p>
          </div>
        )}
      </main>

      {/* ===== EMAIL VERIFICATION MODAL ===== */}
      {modalOrder && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseModal();
          }}
        >
          <div className="modal-box">
            <button
              className="modal-close"
              onClick={handleCloseModal}
              type="button"
              aria-label="Close"
            >
              ✕
            </button>

            <h2 className="modal-title">ยืนยันตัวตน</h2>
            <p className="modal-subtitle">
              กรุณากรอกอีเมลที่ใช้สั่งซื้อเพื่อดูรายละเอียด
            </p>

            <div className="modal-order-info">
              <span className="modal-order-name">{modalOrder.name}</span>
              <span className="modal-order-id">#{modalOrder.orderId}</span>
            </div>

            <form onSubmit={handleVerifyEmail}>
              <input
                type="email"
                className="modal-input"
                placeholder="อีเมลที่ใช้สั่งซื้อ / Your email..."
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                autoComplete="email"
                autoFocus
                required
              />
              <div className="modal-error">
                {modalError && modalError}
              </div>
              <button
                type="submit"
                className="modal-submit"
                disabled={modalLoading || !emailInput.trim()}
              >
                {modalLoading ? "Verifying..." : "ยืนยัน / Verify"}
              </button>
            </form>
          </div>
        </div>
      )}

      <footer className="footer">
        <p>
          © 2026 <strong>Absolute Jersey</strong> — All rights reserved
        </p>
      </footer>
    </>
  );
}
