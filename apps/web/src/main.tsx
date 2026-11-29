import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

// Guard against browser auto-translation / extension DOM mutations (e.g. <font> wrappers around Text nodes)
// causing React to throw NotFoundError on removeChild / insertBefore and crash the entire tree.
if (typeof Node === 'function' && Node.prototype) {
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child && child.parentNode !== this) {
      let ancestor: Node | null = child.parentNode;
      while (ancestor && ancestor.parentNode !== this) {
        ancestor = ancestor.parentNode;
      }
      if (ancestor && ancestor.parentNode === this) {
        originalRemoveChild.call(this, ancestor);
        return child;
      }
      if (typeof console !== 'undefined') {
        console.warn('[DOM Guard] Skipped removeChild on detached or reparented node', child, this);
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    newNode: T,
    referenceNode: Node | null
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      let ancestor: Node | null = referenceNode.parentNode;
      while (ancestor && ancestor.parentNode !== this) {
        ancestor = ancestor.parentNode;
      }
      if (ancestor && ancestor.parentNode === this) {
        return originalInsertBefore.call(this, newNode, ancestor) as T;
      }
      if (typeof console !== 'undefined') {
        console.warn('[DOM Guard] Appended instead of insertBefore for reparented reference node', referenceNode, this);
      }
      return originalInsertBefore.call(this, newNode, null) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary name="TradingOpen">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
