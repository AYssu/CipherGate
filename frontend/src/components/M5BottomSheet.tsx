import React, { useEffect, useRef, useCallback, useState, useId } from 'react';
import { createPortal } from 'react-dom';

interface ActiveSheet {
  node: HTMLDivElement;
  opener: HTMLElement | null;
  open: boolean;
  restoreFocus: boolean;
}
const sheetStack: ActiveSheet[] = [];
const sheetTransition = 'transform 0.35s cubic-bezier(0.32, 0.72, 0, 1)';
const overlayTransition = 'opacity 0.35s cubic-bezier(0.32, 0.72, 0, 1)';
let nextSheetLayer = 999;
let bodyBeforeSheets: { overflow: string } | null = null;
const topSheet = () => sheetStack.findLast(sheet => sheet.open);
const focusableSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,[tabindex],[contenteditable="true"]';
const visible = (element: HTMLElement) => !!element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';
const focusable = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>(focusableSelector))
  .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getAttribute('aria-disabled') !== 'true'
    && !element.closest('[inert],[aria-hidden="true"]') && visible(element));
// Ant Design Select renders its listbox in a body portal. Treat only portals referenced by this sheet as owned.
const ownedPortals = (sheet: ActiveSheet) => Array.from(sheet.node.querySelectorAll<HTMLElement>('[aria-controls],[aria-owns]'))
  .flatMap(trigger => `${trigger.getAttribute('aria-controls') || ''} ${trigger.getAttribute('aria-owns') || ''}`.trim().split(/\s+/))
  .map(id => document.getElementById(id))
  .filter((element): element is HTMLElement => !!element && visible(element))
  .map(element => element.closest<HTMLElement>('.ant-select-dropdown,.ant-picker-dropdown') || element);
const containsFocus = (sheet: ActiveSheet, target: Node) => sheet.node.contains(target) || ownedPortals(sheet).some(portal => portal.contains(target));
const focusFirst = (sheet: ActiveSheet) => (focusable(sheet.node)[0] || sheet.node).focus({ preventScroll: true });
const externalModal = (sheet: ActiveSheet) => Array.from(document.querySelectorAll<HTMLElement>('.ant-modal[role="dialog"]'))
  .some(dialog => !sheet.node.contains(dialog) && visible(dialog));
const releaseSheet = (sheet: ActiveSheet) => {
  const index = sheetStack.indexOf(sheet);
  if (index < 0) return;
  const shouldRestore = sheet.restoreFocus || topSheet() === sheet;
  sheetStack.splice(index, 1);
  if (!sheetStack.length && bodyBeforeSheets) {
    document.body.style.overflow = bodyBeforeSheets.overflow;
    bodyBeforeSheets = null;
    nextSheetLayer = 999;
  }
  if (!shouldRestore) return;
  const top = topSheet();
  if (top && externalModal(top)) return;
  if (sheet.opener?.isConnected && (!top || containsFocus(top, sheet.opener))) sheet.opener.focus({ preventScroll: true });
  else if (top) focusFirst(top);
};

interface M5BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  closeText?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxHeight?: string;
}

const M5BottomSheet: React.FC<M5BottomSheetProps> = ({
  open,
  onClose,
  title,
  closeText,
  children,
  footer,
  maxHeight = '85vh',
}) => {
  const titleId = useId();
  const activeSheetRef = useRef<ActiveSheet | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const [layer, setLayer] = useState(999);
  const sheetRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const currentY = useRef(0);
  const isDragging = useRef(false);

  // 简化状态：mounted 控制是否渲染，shouldAnimate 控制动画方向
  const [mounted, setMounted] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const [shouldAnimate, setShouldAnimate] = useState(false);

  const openedAtRef = useRef(0);
  const generationRef = useRef(0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  // Mount synchronously when opening; effects only schedule animation frames.
  if (open !== wasOpen || (open && !mounted)) {
    setWasOpen(open);
    if (open) { setMounted(true); setShouldAnimate(false); }
  }

  // open 变化时控制挂载和动画
  useEffect(() => {
    if (open) {
      // 新一次打开：取消可能还在跑的关闭定时器
      generationRef.current++;
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (animateTimerRef.current) {
        clearTimeout(animateTimerRef.current);
        animateTimerRef.current = null;
      }
      openedAtRef.current = Date.now();
      // 下一帧触发动画：先渲染初始位置(translateY(100%))，再切换到目标位置
      animateTimerRef.current = setTimeout(() => {
        animateTimerRef.current = null;
        setShouldAnimate(true);
      }, 20);
      let active = activeSheetRef.current;
      if (!active && sheetRef.current) {
        if (!sheetStack.length) bodyBeforeSheets = { overflow: document.body.style.overflow };
        const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const opener = focused && focused !== document.body && !focused.closest('.ant-dropdown,.ant-select-dropdown,.ant-picker-dropdown')
          ? focused : lastTriggerRef.current;
        active = { node: sheetRef.current, opener, open: true, restoreFocus: false };
        activeSheetRef.current = active;
        sheetStack.push(active);
      } else if (active) {
        sheetStack.splice(sheetStack.indexOf(active), 1);
        sheetStack.push(active);
        active.open = true;
        active.restoreFocus = false;
      }
      setLayer(nextSheetLayer++);
      document.body.style.overflow = 'hidden';
      // Do not disable touch gestures on body: Select dropdowns are also portaled there.
      if (active) focusFirst(active);
    } else if (mounted) {
      const active = activeSheetRef.current;
      if (active) { active.restoreFocus = topSheet() === active; active.open = false; }
      // 关闭：先播放退场动画，动画结束后再卸载
      const gen = generationRef.current;
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        // 如果期间又打开了，不卸载
        if (generationRef.current !== gen) return;
        setMounted(false);
        if (activeSheetRef.current) releaseSheet(activeSheetRef.current);
        activeSheetRef.current = null;
      }, 350);
    }
  }, [open, mounted]);

  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      const active = activeSheetRef.current;
      if (!active && event.target instanceof HTMLElement && event.target !== document.body
        && !event.target.closest('.ant-dropdown,.ant-select-dropdown,.ant-picker-dropdown')) lastTriggerRef.current = event.target;
      if (!active || topSheet() !== active || externalModal(active) || !(event.target instanceof Node)) return;
      if (!containsFocus(active, event.target)) focusFirst(active);
    };
    const onKey = (event: KeyboardEvent) => {
      const active = activeSheetRef.current;
      if (!active || topSheet() !== active || externalModal(active) || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        // Select owns Escape while its dropdown is open; closing it must not close the sheet too.
        if (active.node.querySelector('[role="combobox"][aria-expanded="true"]') || ownedPortals(active).length) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      } else if (event.key === 'Tab') {
        const controls = [...focusable(active.node), ...ownedPortals(active).flatMap(focusable)];
        const focused = document.activeElement;
        const index = controls.indexOf(focused as HTMLElement);
        const next = event.shiftKey
          ? controls[index <= 0 ? controls.length - 1 : index - 1]
          : controls[index < 0 || index === controls.length - 1 ? 0 : index + 1];
        event.preventDefault();
        (next || active.node).focus({ preventScroll: true });
      }
    };
    document.addEventListener('focusin', onFocus);
    // Bubble phase lets Select and other child controls consume their own Escape first.
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKey);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (animateTimerRef.current) clearTimeout(animateTimerRef.current);
      if (activeSheetRef.current) releaseSheet(activeSheetRef.current);
      activeSheetRef.current = null;
    };
  }, []);

  const handleClose = useCallback(() => {
    // 防止打开时的点击事件穿透到遮罩触发关闭
    if (Date.now() - openedAtRef.current < 400) return;
    onCloseRef.current();
  }, []);

  // --- 拖拽手势 ---
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    isDragging.current = true;
    startY.current = e.touches[0].clientY;
    currentY.current = 0;
    if (sheetRef.current) {
      sheetRef.current.style.transition = 'none';
    }
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isDragging.current) return;
    const delta = e.touches[0].clientY - startY.current;
    currentY.current = Math.max(0, delta);
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translateY(${currentY.current}px)`;
      const dragRatio = currentY.current / (sheetRef.current.offsetHeight || 1);
      if (overlayRef.current) {
        overlayRef.current.style.opacity = `${1 - dragRatio * 0.6}`;
      }
    }
  }, []);

  const cancelDrag = useCallback(() => {
    if (!isDragging.current) return;
    isDragging.current = false;
    currentY.current = 0;
    if (sheetRef.current) {
      sheetRef.current.style.transition = sheetTransition;
      sheetRef.current.style.transform = 'translateY(0)';
    }
    if (overlayRef.current) {
      overlayRef.current.style.transition = overlayTransition;
      overlayRef.current.style.opacity = '1';
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    if (!isDragging.current) return;
    const threshold = (sheetRef.current?.offsetHeight || 300) * 0.3;
    if (currentY.current > threshold) {
      isDragging.current = false;
      if (sheetRef.current) sheetRef.current.style.transition = sheetTransition;
      if (overlayRef.current) overlayRef.current.style.transition = overlayTransition;
      onCloseRef.current();
    } else {
      cancelDrag();
    }
  }, [cancelDrag]);

  // 尺寸变化时关闭拖拽状态
  useEffect(() => {
    window.addEventListener('resize', cancelDrag);
    return () => window.removeEventListener('resize', cancelDrag);
  }, [cancelDrag]);

  if (!mounted) return null;

  // shouldAnimate=false 时是初始位置（屏幕外），true 时是目标位置（屏幕内）
  const sheetStyle: React.CSSProperties = {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    background: '#fff',
    borderRadius: '16px 16px 0 0',
    maxHeight,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    paddingBottom: 'env(safe-area-inset-bottom, 0px)',
    transform: open && shouldAnimate ? 'translateY(0)' : 'translateY(100%)',
    transition: sheetTransition,
    willChange: 'transform',
  };

  const overlayStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(0,0,0,0.45)',
    zIndex: layer,
    opacity: open && shouldAnimate ? 1 : 0,
    transition: overlayTransition,
    willChange: 'opacity',
  };

  return createPortal(
    <div
      ref={overlayRef}
      style={overlayStyle}
      onClick={handleClose}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {/* Block background gestures on the mask, never on ancestors of scrollable controls. */}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, touchAction: 'none' }} />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal={open ? true : undefined}
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : '操作面板'}
        tabIndex={-1}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 拖拽条 + 标题：拖拽手势只绑定在这个区域 */}
        <div
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={cancelDrag}
          style={{ flexShrink: 0, touchAction: 'none' }}
        >
          <div
            style={{
              width: 32,
              height: 4,
              background: 'rgba(0,0,0,0.15)',
              borderRadius: 2,
              margin: '10px auto 6px',
            }}
          />

          {title && (
            <div style={{
              padding: '0 16px 12px',
              fontSize: 16,
              fontWeight: 600,
              borderBottom: '1px solid #f0f0f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
              <span id={titleId} style={{ minWidth: 0, overflowWrap: 'anywhere', paddingInlineEnd: 12 }}>{title}</span>
              {closeText && (
                <button
                  type="button"
                  onClick={handleClose}
                  style={{
                    border: 0,
                    background: 'transparent',
                    minWidth: 44,
                    minHeight: 44,
                    flexShrink: 0,
                    padding: '8px 0 8px 8px',
                    font: 'inherit',
                    fontSize: 14,
                    color: '#1677ff',
                    fontWeight: 400,
                    cursor: 'pointer',
                  }}
                >
                  {closeText}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="cg-sheet-body" style={{
          padding: '20px 16px',
          paddingBottom: footer ? 24 : 'calc(24px + env(safe-area-inset-bottom))',
          flex: 1,
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          overscrollBehavior: 'contain',
          touchAction: 'pan-y pinch-zoom',
          minHeight: 0,
        }}>
          {children}
        </div>

        {footer && (
          <div className="cg-sheet-footer" style={{
            padding: '16px',
            paddingBottom: 'calc(16px + env(safe-area-inset-bottom))',
            borderTop: '1px solid #f0f0f0',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            flexShrink: 0,
          }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default M5BottomSheet;
