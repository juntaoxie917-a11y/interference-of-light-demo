"use strict";

// Animates display cards and moves the existing controls into the expanded card.
const bindDisplayExpansion = function () {
  const expandButtons = Array.from(document.querySelectorAll(".depth-expand-button"));
  const expandBackdrop = document.querySelector(".depth-expand-backdrop");
  const reducedMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  let expandedCard = null;
  let expandedButton = null;
  let closingCard = null;
  let closingButton = null;
  let expandAnimation = null;
  const controlDeck = document.querySelector(".control-deck");
  const controlHome = controlDeck ? { parent: controlDeck.parentNode, nextSibling: controlDeck.nextSibling } : null;
  let embeddedControlSlot = null;

  function embedControlDeck(card) {
    if (!controlDeck || !controlDeck.parentNode || embeddedControlSlot) return;
    const stage = card.querySelector(".depth-stage");
    if (!stage) return;
    const slot = document.createElement("div");
    slot.className = "expanded-control-slot";
    card.insertBefore(slot, stage);
    slot.appendChild(controlDeck);
    controlDeck.classList.add("expanded-embedded");
    embeddedControlSlot = slot;
  }

  function restoreControlDeck() {
    if (!controlDeck || !embeddedControlSlot) return;
    controlDeck.classList.remove("expanded-embedded");
    if (controlHome && controlHome.parent && controlHome.parent.isConnected) {
      controlHome.parent.insertBefore(controlDeck, controlHome.nextSibling);
    } else {
      const dashboard = document.querySelector(".dashboard");
      if (dashboard) dashboard.insertBefore(controlDeck, dashboard.firstChild);
    }
    embeddedControlSlot.remove();
    embeddedControlSlot = null;
  }

  function updateExpandButton(button, expanded) {
    if (!button) return;
    if (!button.dataset.openLabel) {
      button.dataset.openLabel = button.getAttribute("aria-label") || "放大视图";
      button.dataset.openTitle = button.getAttribute("title") || "放大视图";
    }
    button.setAttribute("aria-expanded", String(expanded));
    button.setAttribute("aria-label", expanded ? "还原三维视图" : button.dataset.openLabel);
    button.title = expanded ? "还原三维视图" : button.dataset.openTitle;
  }

  function finishCollapse(card, button, restoreFocus) {
    if (expandAnimation) {
      try { expandAnimation.cancel(); } catch (error) { /* already finished */ }
      expandAnimation = null;
    }
    restoreControlDeck();
    card.classList.remove("is-expanded", "is-closing");
    updateExpandButton(button, false);
    if (expandedCard === card) expandedCard = null;
    if (expandedButton === button) expandedButton = null;
    if (closingCard === card) closingCard = null;
    if (closingButton === button) closingButton = null;
    document.body.classList.remove("has-expanded-3d");
    if (restoreFocus && button && button.isConnected) button.focus({ preventScroll: true });
  }

  function openExpanded(card, button) {
    if (closingCard) finishCollapse(closingCard, closingButton, false);
    if (expandedCard) finishCollapse(expandedCard, expandedButton, false);
    const first = card.getBoundingClientRect();
    embedControlDeck(card);
    expandedCard = card;
    expandedButton = button;
    document.body.classList.add("has-expanded-3d");
    card.classList.add("is-expanded");
    updateExpandButton(button, true);
    const last = card.getBoundingClientRect();

    if (!reducedMotion.matches && typeof card.animate === "function") {
      const dx = (first.left + first.width / 2) - (last.left + last.width / 2);
      const dy = (first.top + first.height / 2) - (last.top + last.height / 2);
      const scaleX = first.width / last.width;
      const scaleY = first.height / last.height;
      expandAnimation = card.animate([
        { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`, opacity: 0.62, filter: "brightness(0.74)" },
        { transform: "translate(-50%, -50%) translate(0px, 0px) scale(1)", opacity: 1, filter: "brightness(1)" },
      ], { duration: 300, easing: "cubic-bezier(0.2, 0.86, 0.22, 1)" });
      const current = expandAnimation;
      Promise.resolve(current.finished).catch(() => {}).finally(() => {
        if (expandAnimation === current) expandAnimation = null;
      });
    }
  }

  function collapseExpanded(immediate = false) {
    if (!expandedCard) return;
    const card = expandedCard;
    const button = expandedButton;
    if (immediate || reducedMotion.matches || typeof card.animate !== "function") {
      finishCollapse(card, button, true);
      return;
    }
    const first = card.getBoundingClientRect();
    if (expandAnimation) {
      try { expandAnimation.cancel(); } catch (error) { /* already finished */ }
      expandAnimation = null;
    }
    restoreControlDeck();
    card.classList.remove("is-expanded");
    card.classList.add("is-closing");
    updateExpandButton(button, false);
    expandedCard = null;
    expandedButton = null;
    closingCard = card;
    closingButton = button;

    const last = card.getBoundingClientRect();
    const dx = (first.left + first.width / 2) - (last.left + last.width / 2);
    const dy = (first.top + first.height / 2) - (last.top + last.height / 2);
    const scaleX = first.width / last.width;
    const scaleY = first.height / last.height;
    expandAnimation = card.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`, opacity: 1, filter: "brightness(1)" },
      { transform: "translate(0px, 0px) scale(1)", opacity: 0.5, filter: "brightness(0.82)" },
    ], { duration: 230, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
    const current = expandAnimation;
    Promise.resolve(current.finished).catch(() => {}).finally(() => {
      if (closingCard === card) finishCollapse(card, button, true);
    });
  }

  expandButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const card = button.closest(".depth-card");
      if (!card) return;
      if (card === expandedCard) collapseExpanded();
      else openExpanded(card, button);
    });
  });
  expandBackdrop?.addEventListener("click", () => collapseExpanded());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && expandedCard) {
      event.preventDefault();
      collapseExpanded();
    }
  });

  return () => expandedCard ? expandedCard.dataset.expandScene || expandedCard.dataset.depthScene || null : null;
};
