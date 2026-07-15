import React, { useState, useEffect } from 'react';
import { parseSMSNotification } from './utils/smsSimulator';
import { parseBulkNLP } from './utils/nlpParser';

// Seed transactions to make sure the app doesn't start completely blank and looks ready to use
const getInitialTransactions = () => {
  const localData = localStorage.getItem('simple_transactions');
  if (localData) {
    try {
      return JSON.parse(localData);
    } catch (e) {
      console.error(e);
    }
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const getPastDateStr = (daysAgo) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return d.toISOString().split('T')[0];
  };

  const seed = [
    { id: 'tx_seed_1', amount: 450, merchant: 'Zomato Food Order', date: getPastDateStr(1), time: '13:15' },
    { id: 'tx_seed_2', amount: 1200, merchant: 'Shell Petrol Pump', date: getPastDateStr(2), time: '09:00' },
    { id: 'tx_seed_3', amount: 2450, merchant: 'DMart Supermarket', date: getPastDateStr(5), time: '18:45' },
    { id: 'tx_seed_4', amount: 380, merchant: 'Uber Cab Ride', date: todayStr, time: '08:45' },
    { id: 'tx_seed_5', amount: 150, merchant: 'Fruit Stall', date: todayStr, time: '11:20' }
  ];

  localStorage.setItem('simple_transactions', JSON.stringify(seed));
  return seed;
};

const getInitialLimit = () => {
  const localLimit = localStorage.getItem('simple_budget_limit');
  return localLimit ? parseFloat(localLimit) : 30000;
};

export default function App() {
  const [budgetLimit, setBudgetLimit] = useState(getInitialLimit);
  const [transactions, setTransactions] = useState(getInitialTransactions);
  
  // Form State
  const [inputAmount, setInputAmount] = useState('');
  const [inputDesc, setInputDesc] = useState('');
  
  // SMS Simulator / Parse Box State
  const [smsText, setSmsText] = useState('');
  
  // Modal State
  const [showLimitModal, setShowLimitModal] = useState(false);
  const [tempLimitInput, setTempLimitInput] = useState(budgetLimit.toString());

  // Download Timeframe Cycle
  const [downloadCycle, setDownloadCycle] = useState('monthly'); // daily, weekly, monthly, all

  // Theme Sync (keep dark theme enabled)
  useEffect(() => {
    document.body.classList.add('dark-theme');
  }, []);

  // Save changes to localStorage
  const saveTransactions = (updatedList) => {
    setTransactions(updatedList);
    localStorage.setItem('simple_transactions', JSON.stringify(updatedList));
  };

  // Math variables
  const totalSpent = transactions.reduce((sum, t) => sum + t.amount, 0);
  const remainingLimit = budgetLimit - totalSpent;
  const percentUsed = budgetLimit > 0 ? Math.min(100, Math.round((totalSpent / budgetLimit) * 100)) : 0;

  // Days remaining in month math
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const currentDay = today.getDate();
  const remainingDays = Math.max(1, totalDays - currentDay + 1); // includes today

  const dailySafeSpend = Math.max(0, remainingLimit / remainingDays);

  const todayStr = new Date().toISOString().split('T')[0];
  const spentToday = transactions
    .filter(t => t.date === todayStr)
    .reduce((sum, t) => sum + t.amount, 0);

  // Add standard amount/description expense
  const handleAddExpense = (e) => {
    e.preventDefault();
    const amount = parseFloat(inputAmount);
    if (isNaN(amount) || amount <= 0) return;

    const newTx = {
      id: 'tx_' + Date.now() + Math.random().toString(36).substr(2, 4),
      amount,
      merchant: inputDesc.trim() || 'Cash Expense',
      date: todayStr,
      time: new Date().toTimeString().split(' ')[0].substring(0, 5)
    };

    saveTransactions([newTx, ...transactions]);
    setInputAmount('');
    setInputDesc('');
  };

  // Parse PhonePe SMS/natural statement box
  const handleParseSubmit = (e) => {
    e.preventDefault();
    if (!smsText.trim()) return;

    // Try notification regex parser first
    let parsed = parseSMSNotification(smsText);
    
    // If notification regex failed, try bulk NLP extractor
    if (!parsed) {
      const nlpResults = parseBulkNLP(smsText);
      if (nlpResults.length > 0) {
        saveTransactions([...nlpResults, ...transactions]);
        setSmsText('');
        return;
      }
    }

    if (parsed) {
      saveTransactions([parsed, ...transactions]);
      setSmsText('');
    } else {
      alert("Could not extract a valid amount. Try: 'Zomato 450' or paste a PhonePe/bank SMS message.");
    }
  };

  // Preset triggers to help user test PhonePe simulation
  const handlePresetSimulate = (text) => {
    const parsed = parseSMSNotification(text) || parseBulkNLP(text)[0];
    if (parsed) {
      saveTransactions([parsed, ...transactions]);
    }
  };

  // Delete transaction and restore budget limit
  const handleDeleteTransaction = (id) => {
    const updated = transactions.filter(t => t.id !== id);
    saveTransactions(updated);
  };

  // Save budget limit changes
  const handleSaveLimit = (e) => {
    e.preventDefault();
    const limit = parseFloat(tempLimitInput);
    if (isNaN(limit) || limit <= 0) return;

    setBudgetLimit(limit);
    localStorage.setItem('simple_budget_limit', limit.toString());
    setShowLimitModal(false);
  };

  // Sort and calculate chronological running balance
  const getFilteredExportTransactions = () => {
    // 1. Sort transactions by date and time ascending (oldest first) so running balance matches ledger flow
    const sorted = [...transactions].sort((a, b) => {
      const dateComp = a.date.localeCompare(b.date);
      if (dateComp !== 0) return dateComp;
      return a.time.localeCompare(b.time);
    });

    // 2. Loop and map running balance
    let currentBalance = budgetLimit;
    const withBalances = sorted.map(t => {
      currentBalance = currentBalance - t.amount;
      return { ...t, netBalance: currentBalance };
    });

    // 3. Filter chronologically computed entries for the selected export timeframe
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekAgoStr = weekAgo.toISOString().split('T')[0];
    const thisMonthPrefix = new Date().toISOString().substring(0, 7);

    return withBalances.filter(t => {
      if (downloadCycle === 'daily') {
        return t.date === todayStr;
      } else if (downloadCycle === 'weekly') {
        return t.date >= weekAgoStr && t.date <= todayStr;
      } else if (downloadCycle === 'monthly') {
        return t.date.startsWith(thisMonthPrefix);
      }
      return true; // all
    });
  };

  // Download Excel / CSV File
  const handleDownloadExcel = () => {
    const targets = getFilteredExportTransactions();
    if (targets.length === 0) {
      alert("No expenses recorded in the selected cycle.");
      return;
    }

    const headers = ['Date', 'Time', 'Description', 'Amount (INR)', 'Net Balance (INR)'];
    const rows = targets.map(t => [
      t.date,
      t.time,
      `"${t.merchant.replace(/"/g, '""')}"`,
      t.amount,
      t.netBalance
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `statement_${downloadCycle}_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Trigger PDF print layout dialog
  const handlePrintPDF = () => {
    const targets = getFilteredExportTransactions();
    if (targets.length === 0) {
      alert("No expenses recorded in the selected cycle.");
      return;
    }
    window.print();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', alignItems: 'center' }}>
      
      {/* Console Box Container */}
      <div className="tracker-console">
        
        {/* Header Row */}
        <div className="header-row">
          <span className="logo-text">
            <span className="status-dot" title="System Local Active"></span>
            Expense Balance Tracker
          </span>
          <button 
            className="btn btn-secondary" 
            onClick={() => { setTempLimitInput(budgetLimit.toString()); setShowLimitModal(true); }}
            style={{ fontSize: '0.75rem', padding: '0.4rem 0.8rem' }}
          >
            ⚙️ Limit: ₹{budgetLimit.toLocaleString()}
          </button>
        </div>

        {/* Main Remaining Allowance Card */}
        <div className="balance-hero">
          <div className="balance-title">Remaining Expense Limit</div>
          <div className="balance-amount" style={{ color: remainingLimit < 0 ? 'var(--accent-danger)' : 'var(--text-primary)' }}>
            ₹{remainingLimit.toLocaleString()}
          </div>

          <div className="progress-container">
            <div 
              className="progress-fill" 
              style={{ 
                width: `${percentUsed}%`,
                background: remainingLimit < 0 
                  ? 'var(--accent-danger)' 
                  : 'linear-gradient(90deg, var(--accent-primary) 0%, var(--accent-secondary) 100%)' 
              }} 
            />
          </div>

          <div className="balance-subtext">
            <span>₹{totalSpent.toLocaleString()} Spent</span>
            <span>{percentUsed}% limit used</span>
          </div>
        </div>

        {/* Quick Statistics details */}
        <div className="stat-row">
          <div className="stat-card">
            <div className="stat-label">Daily Safe Spend</div>
            <div className="stat-value">₹{Math.round(dailySafeSpend).toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Spent Today</div>
            <div className="stat-value">₹{spentToday.toLocaleString()}</div>
          </div>
        </div>

        {/* Quick PhonePe SMS Simulation Presets */}
        <div style={{ zIndex: 1 }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.4rem', fontWeight: 600 }}>
            ⚡ Simulate PhonePe Alerts (Click to test)
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button className="preset-pill" onClick={() => handlePresetSimulate("UPI: Rs.150 paid to Fruit vendor Successful")}>
              Fruit Stall (₹150)
            </button>
            <button className="preset-pill" onClick={() => handlePresetSimulate("Txn of INR 450 at ZOMATO debited")}>
              Zomato (₹450)
            </button>
            <button className="preset-pill" onClick={() => handlePresetSimulate("Debited Rs.1200 for petrol pump")}>
              Petrol Pump (₹1200)
            </button>
          </div>
        </div>

        {/* Record Expense section */}
        <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1.25rem', zIndex: 1 }}>
          
          {/* Paste SMS / PhonePe notification input */}
          <form onSubmit={handleParseSubmit} className="form-group">
            <label className="form-label">Paste PhonePe SMS or natural statement</label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                className="form-input"
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                placeholder="e.g. Paid Rs 150 to Swiggy or Zomato 450"
                style={{ flex: 1 }}
              />
              <button type="submit" className="btn btn-primary">
                Parse
              </button>
            </div>
          </form>

          {/* Traditional Form entry */}
          <form onSubmit={handleAddExpense} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Or Enter Manually:
            </div>
            <div className="form-row">
              <div className="form-group">
                <input
                  type="number"
                  step="any"
                  className="form-input"
                  value={inputAmount}
                  onChange={(e) => setInputAmount(e.target.value)}
                  placeholder="Amount (₹)"
                  required
                />
              </div>
              <div className="form-group">
                <input
                  type="text"
                  className="form-input"
                  value={inputDesc}
                  onChange={(e) => setInputDesc(e.target.value)}
                  placeholder="Description"
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn btn-secondary" style={{ width: '100%' }}>
              Add Manual Expense
            </button>
          </form>
        </div>

        {/* History Ledger List & Download Center */}
        <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', zIndex: 1 }}>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ fontSize: '0.95rem' }}>📋 Deduction History</h4>
            
            {/* Download Center dropdown and actions */}
            <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
              <select
                className="form-input"
                value={downloadCycle}
                onChange={(e) => setDownloadCycle(e.target.value)}
                style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem', width: '85px', height: '28px' }}
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="all">All</option>
              </select>
              <button 
                className="btn btn-secondary" 
                onClick={handleDownloadExcel}
                style={{ fontSize: '0.68rem', padding: '0.25rem 0.45rem', height: '28px' }}
                title="Download Excel / CSV"
              >
                📥 Excel
              </button>
              <button 
                className="btn btn-secondary" 
                onClick={handlePrintPDF}
                style={{ fontSize: '0.68rem', padding: '0.25rem 0.45rem', height: '28px' }}
                title="Download PDF statement"
              >
                📄 PDF
              </button>
            </div>
          </div>

          {transactions.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
              No expenses recorded. Your remaining budget is intact.
            </div>
          ) : (
            <div className="history-container">
              {transactions.map((t) => (
                <div key={t.id} className="history-item">
                  <div className="history-details">
                    <span className="history-title">{t.merchant}</span>
                    <span className="history-subtext">{t.date} • {t.time}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span className="history-amount">-₹{t.amount}</span>
                    <button
                      onClick={() => handleDeleteTransaction(t.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--accent-danger)',
                        fontSize: '0.9rem',
                        opacity: 0.6
                      }}
                      onMouseEnter={(e) => e.target.style.opacity = '1'}
                      onMouseLeave={(e) => e.target.style.opacity = '0.6'}
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Edit Budget Limit Modal popup */}
        {showLimitModal && (
          <div className="dialog-backdrop" onClick={() => setShowLimitModal(false)}>
            <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
              <h3 style={{ fontSize: '1.1rem' }}>⚙️ Edit Expense Limit</h3>
              
              <form onSubmit={handleSaveLimit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Set Spending Limit Target (₹)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={tempLimitInput}
                    onChange={(e) => setTempLimitInput(e.target.value)}
                    placeholder="e.g. 30000"
                    required
                    autoFocus
                  />
                  <small style={{ color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    This amount defines the strict wallet cap to prevent overspending your PhonePe account.
                  </small>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowLimitModal(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Save Limit
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>

      {/* Hidden Print-only Statement layout for high-fidelity PDF Generation */}
      <div id="print-statement">
        <h2 style={{ textAlign: 'center', marginBottom: '5px', fontFamily: 'var(--font-display)', fontWeight: 800 }}>
          LEDGER EXPENSE STATEMENT
        </h2>
        <p style={{ textAlign: 'center', fontSize: '12px', color: '#555', marginBottom: '25px', fontFamily: 'var(--font-sans)' }}>
          Statement Cycle: <strong>{downloadCycle.toUpperCase()}</strong> | 
          Allowance Budget Limit: <strong>₹{budgetLimit.toLocaleString()}</strong> | 
          Generated on {new Date().toLocaleDateString()}
        </p>

        <table>
          <thead>
            <tr>
              <th style={{ width: '25%' }}>Date & Time</th>
              <th style={{ width: '40%' }}>Description</th>
              <th style={{ width: '15%', textAlign: 'right' }}>Amount</th>
              <th style={{ width: '20%', textAlign: 'right' }}>Running Net Balance</th>
            </tr>
          </thead>
          <tbody>
            {getFilteredExportTransactions().map((t) => (
              <tr key={t.id}>
                <td>{t.date} {t.time}</td>
                <td style={{ fontWeight: 500 }}>{t.merchant}</td>
                <td style={{ textAlign: 'right', color: '#ef4444' }}>-₹{t.amount.toLocaleString()}</td>
                <td style={{ textAlign: 'right', fontWeight: 600 }}>₹{t.netBalance.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={{ marginTop: '30px', textAlign: 'right', fontSize: '11px', color: '#666', borderTop: '1px dotted #ccc', paddingTop: '10px' }}>
          * Calculated chronologically starting from your allowance cap. Antigravity Finance.
        </div>
      </div>

    </div>
  );
}
