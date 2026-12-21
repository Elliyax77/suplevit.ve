import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import menuData from '../data/menu.json';
import { fetchProductsFromSheet } from '../utils/sheets.js';

const STORAGE_KEY = 'suplevit_custom_cms_data_v1';
const SYNC_CHANNEL_NAME = 'suplevit_cms_sync_v1';
const ADMIN_PWD_SESSION_KEY = 'suplevit_dev_pwd';
const SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/1ThpuQvGzyBjZNuZr72oJLmY3pTKRDVoorzMU2RiaRi8/export?format=csv';

const SuplevitDataContext = createContext(null);

export function SuplevitDataProvider({ children }) {
  const [restaurant, setRestaurant] = useState(menuData.restaurant);
  const [theme, setTheme] = useState(menuData.theme);
  const [categories, setCategories] = useState(menuData.categories);
  const [isLoading, setIsLoading] = useState(true);
  const [exchangeRate, setExchangeRate] = useState(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [hasCustomEdits, setHasCustomEdits] = useState(false);
  const [syncStatus, setSyncStatus] = useState('idle'); // 'idle' | 'saving' | 'synced' | 'local-only' | 'error'
  const [syncError, setSyncError] = useState('');

  const latestRef = useRef({
    restaurant: menuData.restaurant,
    theme: menuData.theme,
    categories: menuData.categories,
  });
  const channelRef = useRef(null);

  const applyBundle = useCallback((bundle, markCustom = true) => {
    if (!bundle || typeof bundle !== 'object') return;
    const nextRestaurant = bundle.restaurant || latestRef.current.restaurant;
    const nextTheme = bundle.theme || latestRef.current.theme;
    const nextCategories =
      Array.isArray(bundle.categories) && bundle.categories.length > 0
        ? bundle.categories
        : latestRef.current.categories;

    latestRef.current = {
      restaurant: nextRestaurant,
      theme: nextTheme,
      categories: nextCategories,
    };

    setRestaurant(nextRestaurant);
    setTheme(nextTheme);
    setCategories(nextCategories);
    setHasCustomEdits(markCustom);
    if (nextRestaurant?.name) {
      document.title = nextRestaurant.name;
    }
  }, []);

  // 1. Carga inicial: Tasa BCV + Backend (/api/cms) primero -> LocalStorage -> Google Sheet / menuData
  useEffect(() => {
    let isMounted = true;

    fetch('https://ve.dolarapi.com/v1/dolares/oficial')
      .then(res => res.json())
      .then(data => {
        if (isMounted && data && data.promedio) {
          setExchangeRate(data.promedio);
        }
      })
      .catch(err => console.error('Error fetching BCV rate:', err));

    const loadInitialData = async () => {
      // A. Intentar leer primero desde el backend compartido (/api/cms)
      try {
        const res = await fetch('/api/cms', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json?.data && Array.isArray(json.data.categories) && json.data.categories.length > 0) {
            if (!isMounted) return;
            applyBundle(json.data, true);
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(json.data));
            } catch {
              // Ignorar si excede cuota local
            }
            setSyncStatus('synced');
            setIsLoading(false);
            return;
          }
        }
      } catch (err) {
        console.warn('Suplevit CMS: Backend no disponible, usando respaldo local/Sheet.', err);
      }

      // B. Respaldo en localStorage si existe
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.categories) && parsed.categories.length > 0) {
            if (!isMounted) return;
            applyBundle(parsed, true);
            setIsLoading(false);
            return;
          }
        } catch (e) {
          console.error('Error leyendo datos locales guardados:', e);
        }
      }

      // C. Google Sheet / menu.json por defecto
      const sheetData = await fetchProductsFromSheet(SHEET_CSV_URL);
      if (!isMounted) return;
      applyBundle(sheetData, false);
      setIsLoading(false);
    };

    loadInitialData();

    return () => {
      isMounted = false;
    };
  }, [applyBundle]);

  // Sincronizar colores del tema
  useEffect(() => {
    if (theme && theme.primaryColor) {
      document.documentElement.style.setProperty('--primary-color', theme.primaryColor);
      document.documentElement.style.setProperty('--primary-hover', theme.primaryColor + 'cc');
    }
  }, [theme]);

  // Sincronización en tiempo real entre pestañas del navegador (BroadcastChannel + storage event)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channelRef.current = channel;
      channel.onmessage = (event) => {
        if (event?.data?.type === 'SYNC_BUNDLE' && event.data.payload) {
          applyBundle(event.data.payload, true);
        } else if (event?.data?.type === 'RESET_BUNDLE' && event.data.payload) {
          applyBundle(event.data.payload, false);
        }
      };
    }

    const handleStorage = (e) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue);
        applyBundle(parsed, true);
      } catch {
        // Ignorar JSON inválido
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
      if (channelRef.current) {
        channelRef.current.close();
        channelRef.current = null;
      }
    };
  }, [applyBundle]);

  // Triggers de acceso oculto: atajos de teclado y URL hash
  useEffect(() => {
    const checkUrlTrigger = () => {
      const hash = window.location.hash.toLowerCase();
      const search = window.location.search.toLowerCase();
      if (hash === '#admin' || hash === '#dashboard' || search.includes('admin=true')) {
        setAdminOpen(true);
      }
    };
    checkUrlTrigger();
    window.addEventListener('hashchange', checkUrlTrigger);

    const handleKeyDown = (e) => {
      // Atajos: Ctrl+Shift+S (Suplevit) o Ctrl+Shift+K
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'S' || e.key === 's' || e.key === 'K' || e.key === 'k')) {
        e.preventDefault();
        setAdminOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('hashchange', checkUrlTrigger);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Guardado en LocalStorage + BroadcastChannel + Backend (/api/cms)
  const persistData = useCallback(async (newRestaurant, newTheme, newCategories) => {
    const payload = {
      restaurant: newRestaurant,
      theme: newTheme,
      categories: newCategories,
      updatedAt: new Date().toISOString()
    };

    latestRef.current = {
      restaurant: newRestaurant,
      theme: newTheme,
      categories: newCategories,
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      setHasCustomEdits(true);
      if (channelRef.current) {
        channelRef.current.postMessage({ type: 'SYNC_BUNDLE', payload });
      }
    } catch (err) {
      console.error('Error guardando en localStorage:', err);
    }

    setSyncStatus('saving');
    setSyncError('');
    try {
      const adminPwd = sessionStorage.getItem(ADMIN_PWD_SESSION_KEY) || 'suplevit2026';
      const res = await fetch('/api/cms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPwd,
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setSyncStatus('synced');
        return { ok: true };
      }

      const errData = await res.json().catch(() => ({}));
      if (res.status === 503 && errData.error === 'BACKEND_NOT_CONFIGURED') {
        setSyncStatus('local-only');
        setSyncError(errData.message || 'Backend sin base de datos configurada en Vercel.');
        return { ok: false, localOnly: true };
      }

      setSyncStatus('error');
      setSyncError(errData.message || `Error HTTP ${res.status}`);
      return { ok: false, error: errData.message };
    } catch (err) {
      setSyncStatus('error');
      setSyncError(err.message || 'No se pudo conectar con /api/cms');
      return { ok: false, error: err.message };
    }
  }, []);

  // CRUD de Productos / Suplementos
  const updateProduct = (updatedProduct, targetCategoryName) => {
    setCategories(prevCats => {
      let cleanedCats = prevCats.map(cat => ({
        ...cat,
        items: (cat.items || []).filter(item => item.id !== updatedProduct.id)
      }));

      const destCatName = targetCategoryName || (
        prevCats.find(c => (c.items || []).some(i => i.id === updatedProduct.id))?.name || 'Catálogo de Suplementos'
      );

      let found = false;
      let nextCats = cleanedCats.map(cat => {
        if (cat.name.toLowerCase() === destCatName.toLowerCase()) {
          found = true;
          return {
            ...cat,
            items: [updatedProduct, ...cat.items]
          };
        }
        return cat;
      });

      if (!found) {
        nextCats.push({
          id: `c_${Date.now()}`,
          name: destCatName,
          items: [updatedProduct]
        });
      }

      persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
      return nextCats;
    });
  };

  const addProduct = (newProduct, targetCategoryName) => {
    const productId = newProduct.id || `p_${Date.now()}`;
    const productToAdd = { ...newProduct, id: productId };
    const destCatName = targetCategoryName || 'Catálogo de Suplementos';

    setCategories(prevCats => {
      let found = false;
      let nextCats = prevCats.map(cat => {
        if (cat.name.toLowerCase() === destCatName.toLowerCase()) {
          found = true;
          return {
            ...cat,
            items: [productToAdd, ...(cat.items || [])]
          };
        }
        return cat;
      });

      if (!found) {
        nextCats.push({
          id: `c_${Date.now()}`,
          name: destCatName,
          items: [productToAdd]
        });
      }

      persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
      return nextCats;
    });

    return productId;
  };

  const deleteProduct = (productId) => {
    setCategories(prevCats => {
      const nextCats = prevCats.map(cat => ({
        ...cat,
        items: (cat.items || []).filter(item => item.id !== productId)
      }));
      persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
      return nextCats;
    });
  };

  const updateRestaurantInfo = (info) => {
    const updated = { ...latestRef.current.restaurant, ...info };
    setRestaurant(updated);
    if (updated.name) document.title = updated.name;
    persistData(updated, latestRef.current.theme, latestRef.current.categories);
  };

  const updateCategories = (newCategories) => {
    setCategories(newCategories);
    persistData(latestRef.current.restaurant, latestRef.current.theme, newCategories);
  };

  const addCategory = (categoryName) => {
    if (!categoryName || !categoryName.trim()) return;
    const trimmed = categoryName.trim();
    if (latestRef.current.categories.some(c => c.name.toLowerCase() === trimmed.toLowerCase())) return;
    const newCat = {
      id: `c_${Date.now()}`,
      name: trimmed,
      items: []
    };
    const nextCats = [...latestRef.current.categories, newCat];
    setCategories(nextCats);
    persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
  };

  const deleteCategory = (categoryId) => {
    const nextCats = latestRef.current.categories.filter(c => c.id !== categoryId);
    setCategories(nextCats);
    persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
  };

  const moveProductOrder = (productId, direction) => {
    setCategories(prevCats => {
      const nextCats = prevCats.map(cat => {
        const items = cat.items || [];
        const index = items.findIndex(item => item.id === productId);
        if (index === -1) return cat;

        const newItems = [...items];
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= newItems.length) return cat;

        const [movedItem] = newItems.splice(index, 1);
        newItems.splice(targetIndex, 0, movedItem);

        return {
          ...cat,
          items: newItems
        };
      });

      persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
      return nextCats;
    });
  };

  const applySortingToCategories = (criteria) => {
    setCategories(prevCats => {
      const sortFn = (a, b) => {
        switch (criteria) {
          case 'name-asc':
            return (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' });
          case 'name-desc':
            return (b.name || '').localeCompare(a.name || '', 'es', { sensitivity: 'base' });
          case 'price-asc':
            return (Number(a.priceBcv || a.price) || 0) - (Number(b.priceBcv || b.price) || 0);
          case 'price-desc':
            return (Number(b.priceBcv || b.price) || 0) - (Number(a.priceBcv || a.price) || 0);
          case 'stock-desc':
            return (Number(b.stock) || 0) - (Number(a.stock) || 0);
          case 'stock-asc':
            return (Number(a.stock) || 0) - (Number(b.stock) || 0);
          case 'brand-asc':
            return (a.brand || '').localeCompare(b.brand || '', 'es', { sensitivity: 'base' });
          default:
            return 0;
        }
      };

      const nextCats = prevCats.map(cat => ({
        ...cat,
        items: [...(cat.items || [])].sort(sortFn)
      }));

      persistData(latestRef.current.restaurant, latestRef.current.theme, nextCats);
      return nextCats;
    });
  };

  const resetToDefaults = async () => {
    localStorage.removeItem(STORAGE_KEY);
    setHasCustomEdits(false);
    setIsLoading(true);
    try {
      const adminPwd = sessionStorage.getItem(ADMIN_PWD_SESSION_KEY) || 'suplevit2026';
      await fetch('/api/cms', {
        method: 'DELETE',
        headers: { 'x-admin-password': adminPwd },
      });
    } catch {
      // Ignorar si backend no está disponible
    }
    const data = await fetchProductsFromSheet(SHEET_CSV_URL);
    applyBundle(data, false);
    if (channelRef.current) {
      channelRef.current.postMessage({ type: 'RESET_BUNDLE', payload: data });
    }
    setSyncStatus('idle');
    setSyncError('');
    setIsLoading(false);
  };

  const exportBackupData = () => {
    const payload = {
      system: 'Suplevit Admin CMS',
      version: '1.0',
      exportDate: new Date().toISOString(),
      restaurant: latestRef.current.restaurant,
      theme: latestRef.current.theme,
      categories: latestRef.current.categories
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `suplevit_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const importBackupData = (jsonString) => {
    try {
      const parsed = JSON.parse(jsonString);
      if (!parsed.categories || !Array.isArray(parsed.categories)) {
        throw new Error('El archivo no contiene un catálogo válido de categorías');
      }
      const nextRestaurant = parsed.restaurant || latestRef.current.restaurant;
      const nextTheme = parsed.theme || latestRef.current.theme;
      applyBundle({ restaurant: nextRestaurant, theme: nextTheme, categories: parsed.categories }, true);
      persistData(nextRestaurant, nextTheme, parsed.categories);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  };

  return (
    <SuplevitDataContext.Provider value={{
      restaurant,
      theme,
      categories,
      isLoading,
      exchangeRate,
      adminOpen,
      setAdminOpen,
      hasCustomEdits,
      syncStatus,
      syncError,
      updateProduct,
      addProduct,
      deleteProduct,
      updateRestaurantInfo,
      updateCategories,
      addCategory,
      deleteCategory,
      moveProductOrder,
      applySortingToCategories,
      resetToDefaults,
      exportBackupData,
      importBackupData
    }}>
      {children}
    </SuplevitDataContext.Provider>
  );
}

export function useSuplevitData() {
  const ctx = useContext(SuplevitDataContext);
  if (!ctx) {
    throw new Error('useSuplevitData debe ser utilizado dentro de SuplevitDataProvider');
  }
  return ctx;
}
