# Product Carousel Modal in Gallery View

**Status:** resolved (2026-12-24)
**Created:** 2026-08-20  
**Last Updated:** 2026-08-20

---

## 📋 Overview

Replace existing photo preview sheet with a swipeable carousel modal where each slide represents one product. User can click any product photo in gallery grid to open carousel, navigate via swipe/arrows, and open drawer for detailed view.

---

## 🎯 Requirements

### **Trigger & Entry Point**
- **Trigger:** Click product photo in gallery grid
- **Initial Slide:** The clicked product becomes slide 1
- **Data Source:** All products visible in current view (respecting brand filter if active)

### **Carousel Behavior**
- **Loop:** No infinite loop (stop at first/last slides)
- **Auto-play:** Disabled (manual swipe only)
- **Navigation:** 
  - Desktop (≥768px): Arrows always visible + mouse drag
  - Mobile (<768px): Swipe gestures + auto-hide arrows after inactivity
- **Pagination:** Count text "X of Y" centered at bottom
- **Animation:** Follow shadcn carousel standard

### **Layout & Positioning**
- **Desktop (≥768px):** 90vw × 85vh, centered, backdrop blur
- **Mobile (<768px):** 100vw × 100vh, full screen

### **Slide Content Overlay**
```
┌─────────────────────────────┐
│ Brand (badge, top-left)     │
│ Product Name (bold, below)  │
│                             │
│      [FULL PHOTO]           │
│                             │
│ PIC Name (muted, bottom)    │
│              [Drawer Btn]   │ ← button bottom-right
└─────────────────────────────┘

Pagination: "X of Y" centered at bottom
```

### **Actions**
- **Keyboard Navigation:** Arrow keys (←→), Esc close + focus trap
- **Drawer Button:** Opens sheet with detailed info (drawer content TBA)

---

## 🧱 Technical Implementation

### **Files to Create/Modify**
1. ✅ `components/ui/carousel.tsx` - Already installed from shadcn
2. ⬜ `components/product-carousel-modal.tsx` - NEW main carousel component
3. ⬜ `components/gallery-photo-drawer.tsx` - NEW drawer sheet (content TBA)
4. ⬜ Modify `components/gallery-grid.tsx` - Replace Dialog with carousel modal

### **Dependencies**
- shadcn/ui carousel component (just installed)
- @tanstack/react-virtual (already available)
- tailwindcss utilities
- motion/react (for custom animations if needed)

### **Data Flow**
```typescript
interface CarouselProduct {
  id: string
  filename: string
  productName: string
  brand: string
  picName: string
  shopeeLink: string | null
  tiktokLink: string | null
  createdAt: string
}

// Will need to fetch filtered products from API
const getFilteredProducts = async (brandFilter?: string) => {
  // Join photos + products tables
  // Apply brand filter if provided
  // Return array of CarouselProduct
}
```

---

## 📝 Checklist

- [ ] Create `ProductCarouselModal` component
- [ ] Implement slide layout with photo + overlay text
- [ ] Integrate into `GalleryGrid` page
- [ ] Add keyboard navigation (arrows + esc)
- [ ] Add focus trap
- [ ] Test mobile responsive behavior
- [ ] Browser QC verification
- [ ] Update docs (`docs/agents/domain.md` jika ada istilah baru)

---

## 🚨 Notes

- Drawer content details pending user confirmation
- Use Field-based layout pattern per project standards
- Ensure WCAG AA accessibility compliance
- TypeScript strict mode, no `any` types

## Comments

- 2026-12-24: carousel dan drawer detail sudah dipakai galeri; sisanya dikerjakan di `carousel-detail-drawer/`. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
