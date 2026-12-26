# Product Carousel Modal - Implementation Tickets

**Spec:** `.scratch/product-carousel-modal/spec.md`  
**Created:** 2026-08-20  
**Status:** resolved (2026-12-24)

---

## 🎯 Epic: Gallery Photo Carousel Modal

Replace current photo preview dialog with swipeable carousel modal for better product discovery experience.

---

### Ticket 1: Setup & Data Mapping
**Priority:** 🔴 High (Blocking)  
**Status:** ✅ Complete

**Description:**  
Map photos from database with affiliate links from products registry.

**Acceptance Criteria:**
- [x] Helper function `mapPhotosToCarouselProducts()` created in `gallery-grid.tsx`
- [x] Photos joined with products table for affiliate links
- [x] State management for `carouselProducts` array added
- [x] Auto-load on component mount

**Files Modified:**
- `components/gallery-grid.tsx`

**Notes:**
- Products come from API `/api/products`
- Photos filtered by gallery view filters (brand/pic/search)

---

### Ticket 2: Create ProductCarouselModal Component
**Priority:** 🔴 High  
**Status:** ⚠️ In Progress

**Description:**  
Build carousel modal with swipable slides, navigation controls, and overlay info.

**Acceptance Criteria:**
- [ ] Full-screen modal with backdrop blur
- [ ] Shadcn Carousel integration
- [ ] Photo display with aspect ratio 4:5
- [ ] Overlay text: Brand badge, Product name, PIC name
- [ ] Drawer button at bottom-right
- [ ] Pagination "X of Y" indicator
- [ ] Keyboard navigation (←→ Esc)
- [ ] Responsive breakpoints (mobile/desktop)

**Files Created/Modified:**
- ✨ NEW: `components/product-carousel-modal.tsx`
- ➕ UPDATED: N/A

**Current Issues:**
- Carousel items not rendering properly
- Fixed overlay appears but slides empty
- Need to debug why shadcn carousel doesn't populate

**Debug Notes:**
```javascript
// Browser shows:
overlay: exists ✓
carousel region: missing ✗
slides: count = 0 ✗
arrows: hidden ✗
```

---

### Ticket 3: Integrate Carousel into Gallery Grid
**Priority:** 🔴 High  
**Status:** ⚠️ In Progress

**Description:**  
Connect carousel modal to existing photo click handlers in gallery grid.

**Acceptance Criteria:**
- [ ] Click photo → opens carousel
- [ ] Initial slide = clicked product index
- [ ] Close handler works correctly
- [ ] Drawer button callback implemented

**Files Modified:**
- `components/gallery-grid.tsx`

**Notes:**
- Replaced Dialog with animated modal overlay
- Added state management for `showCarousel`, `selectedSlideIndex`
- TODO: Implement drawer sheet (Ticket 4)

---

### Ticket 4: Product Detail Drawer Sheet
**Priority:** 🟡 Medium  
**Status:** ⏳ Pending (blocked by Ticket 2)

**Description:**  
Create drawer sheet that opens when clicking "Detail Produk" button inside carousel.

**Acceptance Criteria:**
- [ ] Field-based layout (shadcn Field components)
- [ ] Display all product fields:
  - Brand
  - Product Name
  - PIC Name
  - Shopee Link (+ Copy button)
  - TikTok Link (+ Copy button if exists)
  - Created At
- [ ] Edit & Delete action buttons at bottom
- [ ] Proper spacing and padding
- [ ] Mobile responsive width

**Implementation Pattern:**
Match structure dari Gallery Upload Sheet:
```tsx
<FieldGroup>
  <Field>
    <FieldLabel>Brand</FieldLabel>
    <span>{value}</span>
  </Field>
  // ... other fields
</FieldGroup>
```

---

### Ticket 5: Browser QC & Testing
**Priority:** 🟢 Low  
**Status:** ⏳ Pending (all tickets must be complete first)

**Description:**  
Manual verification in browser for all carousel functionality.

**QC Checklist:**
- [ ] Click any photo → carousel opens smoothly
- [ ] Swipe gestures work on mobile
- [ ] Arrow buttons navigate slides
- [ ] Keyboard ←→ navigation functional
- [ ] Escape key closes modal
- [ ] Close button (✕) works
- [ ] Drawer button opens detail sheet
- [ ] Responsive behavior correct
- [ ] Animation smooth (no jank)
- [ ] No console errors

**Screenshots Required:**
- Desktop view (full carousel)
- Mobile view (responsive)
- Detail drawer sheet

---

## 📊 Progress Summary

| Ticket | Status | Priority | Notes |
|--------|--------|----------|-------|
| Setup & Data Mapping | ✅ Done | High | Working correctly |
| ProductCarouselModal | ⚠️ In Progress | High | Debugging render issue |
| Gallery Integration | ⚠️ In Progress | High | Basic flow works |
| Detail Drawer | ⏳ Pending | Medium | Blocker: need carousel first |
| Browser QC | ⏳ Pending | Low | Last step |

---

## 🚨 Current Blockers

1. **Main Issue:** Carousel component not rendering slides despite data being present
2. **Possible Causes:**
   - React hydration timing issue
   - Shadcn carousel needs specific DOM structure
   - State update delay preventing render
   - Embla carousel initialization problem

3. **Next Action Options:**
   - A) Deep debug carousel structure (time-intensive)
   - B) Try alternative approach (simple div + Hamster.js)
   - C) Simplify carousel implementation manually

**Recommendation:** If debugging > 2 hours with no progress, switch to option B or C.

---

## 📝 Technical Notes

### Dependencies Installed
- `@tanstack/react-virtual` (from shadcn carousel install)
- `embla-carousel-react` (underlying carousel engine)
- `motion/react` (for animations)

### Key Files
- `components/ui/carousel.tsx` - SHADCN native component
- `components/product-carousel-modal.tsx` - Custom wrapper component
- `components/gallery-grid.tsx` - Integration point

### Data Flow
```typescript
GalleryGrid
  ↓ initialPhotos + products props
  mapPhotosToCarouselProducts() helper
  ↓ carouselProducts state
  ProductCarouselModal
    ↓ products prop
    Carousel (shadcn)
      ↓ slides per product
      Overlay UI (Badge, Button, etc.)
      Drawer trigger
```

### Browser Debug Commands
```bash
# Check if modal exists
document.querySelectorAll('.fixed\\:inset-0').length
// Should be 1

# Check carousel elements
document.querySelector('[aria-roledescription="carousel"]')
// Should return element, not null

# Check slides
document.querySelectorAll('[data-slot="carousel-item"]').length
// Should equal products.length (usually 2-4)
```

## Comments

- 2026-12-24: status per tiket di dalam berkas ini adalah catatan Agustus 2026 dan tidak lagi berlaku. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
