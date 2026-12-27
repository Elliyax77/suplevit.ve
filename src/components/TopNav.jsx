import React from 'react';
import { ShoppingCart, MessageCircle } from 'lucide-react';

export default function TopNav({ cartCount, onCartClick }) {
  const scrollToSection = (id) => {
    if (id === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <nav className="top-nav">
      <button
        type="button"
        className="nav-logo"
        onClick={() => scrollToSection('top')}
        aria-label="Suplevit, volver al inicio"
      >
        <img src="/suplevit-logo.png" alt="Suplevit Logo" className="nav-logo-img" />
        <span className="nav-brand-name">Suplevit</span>
      </button>

      <div className="nav-center-links" aria-label="Navegación principal">
        <button type="button" className="nav-link-btn" onClick={() => scrollToSection('top')}>
          Inicio
        </button>
        <button type="button" className="nav-link-btn" onClick={() => scrollToSection('beneficios')}>
          ¿Por qué Suplevit?
        </button>
        <button type="button" className="nav-link-btn" onClick={() => scrollToSection('catalog')}>
          Productos
        </button>
      </div>

      <div className="nav-actions">
        <button
          type="button"
          className="nav-link-btn nav-mobile-catalog"
          onClick={() => scrollToSection('catalog')}
        >
          Productos
        </button>
        <a
          href="https://wa.me/584224657359"
          target="_blank"
          rel="noopener noreferrer"
          className="nav-whatsapp-btn"
        >
          <MessageCircle size={17} />
          <span>WhatsApp</span>
        </a>
        <button
          type="button"
          className="nav-cart-btn"
          onClick={onCartClick}
          aria-label="Abrir carrito"
        >
          <ShoppingCart size={22} />
          {cartCount > 0 && <span className="nav-cart-badge">{cartCount}</span>}
        </button>
      </div>
    </nav>
  );
}
