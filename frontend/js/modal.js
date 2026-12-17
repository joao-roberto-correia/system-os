/* Gerenciador compartilhado de janelas modais, foco e confirmações (QA-06). */
(function (global) {
  'use strict';

  const SELETOR_FOCAVEL = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  const SELETOR_FALLBACK = [
    '#app button:not([disabled])',
    '#app a[href]',
    '#app input:not([disabled])',
    '#app select:not([disabled])',
    '#app textarea:not([disabled])',
    '#app [tabindex]',
  ].join(',');

  let ativo = null;
  let sequencia = 0;
  let documentoComListeners = null;

  function documento() {
    return global.document;
  }

  function escapar(valor) {
    if (typeof global.esc === 'function') return global.esc(valor);
    return String(valor ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function elementosFocaveis(raiz) {
    if (!raiz || typeof raiz.querySelectorAll !== 'function') return [];
    return Array.from(raiz.querySelectorAll(SELETOR_FOCAVEL)).filter((el) => {
      if (!el || el.disabled || el.hidden) return false;
      if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') return false;
      if (typeof el.closest === 'function' && el.closest('[hidden]')) return false;
      return true;
    });
  }

  function focar(el) {
    if (!el || typeof el.focus !== 'function') return false;
    try {
      el.focus();
      return true;
    } catch {
      return false;
    }
  }

  function resolverFoco(alvo, contexto, usarDocumento = false) {
    if (!alvo) return null;
    if (typeof alvo === 'string') {
      if (usarDocumento) return documento()?.querySelector?.(alvo) || null;
      return contexto?.querySelector?.(alvo) || null;
    }
    if (typeof alvo === 'function') return alvo(contexto, documento());
    return alvo;
  }

  function estaConectado(el) {
    if (!el) return false;
    if (typeof el.isConnected === 'boolean') return el.isConnected;
    const doc = documento();
    if (doc?.body && typeof doc.body.contains === 'function') return doc.body.contains(el);
    return true;
  }

  function bloquearFundo(estado) {
    const doc = documento();
    const app = doc?.querySelector?.('#app');
    if (!app) return;
    const registro = {
      el: app,
      inert: app.inert,
      ariaHidden: typeof app.getAttribute === 'function' ? app.getAttribute('aria-hidden') : null,
    };
    estado.fundo.push(registro);
    try { app.inert = true; } catch { /* navegador sem inert: overlay e focusin contêm o foco */ }
    if (typeof app.setAttribute === 'function') app.setAttribute('aria-hidden', 'true');
  }

  function restaurarFundo(estado) {
    for (const registro of estado.fundo || []) {
      try { registro.el.inert = registro.inert; } catch { /* ignorado */ }
      if (typeof registro.el.setAttribute !== 'function') continue;
      if (registro.ariaHidden === null || registro.ariaHidden === undefined) {
        registro.el.removeAttribute?.('aria-hidden');
      } else {
        registro.el.setAttribute('aria-hidden', registro.ariaHidden);
      }
    }
    estado.fundo = [];
  }

  function aoTeclar(evento) {
    if (!ativo) return;
    const tecla = evento.key;
    if (tecla === 'Escape' || tecla === 'Esc') {
      const permitido = typeof ativo.opcoes.closeOnEscape === 'function'
        ? ativo.opcoes.closeOnEscape(ativo)
        : ativo.opcoes.closeOnEscape !== false;
      evento.stopPropagation?.();
      evento.preventDefault?.();
      if (permitido) fechar(ativo, ativo.opcoes.escapeValue);
      return;
    }
    if (tecla !== 'Tab') return;
    evento.preventDefault?.();
    evento.stopPropagation?.();
    const lista = elementosFocaveis(ativo.dialogo);
    if (!lista.length) {
      focar(ativo.dialogo);
      return;
    }
    const doc = documento();
    const indice = lista.indexOf(doc ? doc.activeElement : null);
    let destino;
    if (evento.shiftKey) {
      destino = indice > 0 ? lista[indice - 1] : lista[lista.length - 1];
    } else {
      destino = indice >= 0 && indice < lista.length - 1 ? lista[indice + 1] : lista[0];
    }
    focar(destino);
  }

  function aoFocar(evento) {
    if (!ativo) return;
    const alvo = evento.target;
    if (alvo && typeof ativo.dialogo.contains === 'function' && ativo.dialogo.contains(alvo)) return;
    const lista = elementosFocaveis(ativo.dialogo);
    focar(lista[0] || ativo.dialogo);
  }

  function garantirListeners(doc) {
    if (!doc || typeof doc.addEventListener !== 'function') return;
    if (documentoComListeners === doc) return;
    doc.addEventListener('keydown', aoTeclar, true);
    doc.addEventListener('focusin', aoFocar, true);
    documentoComListeners = doc;
  }

  function focoFallback(doc, opcoes) {
    const configurado = resolverFoco(opcoes?.fallbackFocus, doc, true);
    if (configurado) return configurado;
    if (!doc) return null;
    const primeiro = typeof doc.querySelector === 'function' ? doc.querySelector(SELETOR_FALLBACK) : null;
    if (primeiro) return primeiro;
    const destino = (typeof doc.querySelector === 'function' && (doc.querySelector('main') || doc.querySelector('#app'))) || doc.body;
    if (destino && typeof destino.hasAttribute === 'function' && !destino.hasAttribute('tabindex')) {
      destino.setAttribute('tabindex', '-1');
    }
    return destino;
  }

  function fechar(estado, valor) {
    if (!estado || estado.fechado) return;
    estado.fechado = true;
    if (ativo === estado) ativo = null;
    if (typeof estado.overlay?.remove === 'function') estado.overlay.remove();
    else if (estado.overlay?.parentNode) estado.overlay.parentNode.removeChild(estado.overlay);
    restaurarFundo(estado);
    const doc = documento();
    const origemValida = estado.opener && estaConectado(estado.opener) && !estado.opener.disabled;
    const destino = origemValida ? estado.opener : focoFallback(doc, estado.opcoes);
    focar(destino);
    if (typeof estado.opcoes.onClose === 'function') {
      try { estado.opcoes.onClose(valor); } catch { /* fechamento não pode ser bloqueado pela UI */ }
    }
  }

  function abrir(opcoes = {}) {
    const doc = documento();
    if (!doc || !doc.body || typeof doc.createElement !== 'function') return null;
    if (ativo) fechar(ativo, ativo.opcoes.escapeValue);
    garantirListeners(doc);
    const id = opcoes.id || `systemos-modal-${++sequencia}`;
    const tituloId = `${id}-title`;
    const overlay = doc.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = id;
    const opener = opcoes.opener
      || (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
    const temTitulo = opcoes.title !== undefined && opcoes.title !== null && opcoes.title !== '';
    const conteudo = opcoes.content !== undefined ? opcoes.content : (opcoes.html || '');
    const rotulo = temTitulo
      ? ` aria-labelledby="${escapar(tituloId)}"`
      : ` aria-label="${escapar(opcoes.ariaLabel || 'Janela de diálogo')}"`;
    const descricao = opcoes.describedBy ? ` aria-describedby="${escapar(opcoes.describedBy)}"` : '';
    overlay.innerHTML = `<div class="panel modal-dialog" role="dialog" aria-modal="true"${rotulo}${descricao} tabindex="-1">`
      + `${temTitulo ? `<h2 class="modal-title" id="${escapar(tituloId)}">${opcoes.title}</h2>` : ''}`
      + `<div class="modal-body">${conteudo}</div></div>`;
    const dialogo = typeof overlay.querySelector === 'function' ? overlay.querySelector('.modal-dialog') : null;
    const estado = {
      id, overlay, dialogo, opcoes, opener, fundo: [], fechado: false, tituloId,
    };
    ativo = estado;
    bloquearFundo(estado);
    doc.body.append(overlay);
    const alvoInicial = resolverFoco(opcoes.initialFocus, dialogo, false);
    if (!focar(alvoInicial)) {
      const lista = elementosFocaveis(dialogo);
      if (!focar(lista[0])) focar(dialogo);
    }
    if (overlay.addEventListener) {
      overlay.addEventListener('click', (evento) => {
        if (evento.target !== overlay || opcoes.closeOnBackdrop !== true) return;
        const permitido = typeof opcoes.closeOnEscape === 'function'
          ? opcoes.closeOnEscape(estado)
          : opcoes.closeOnEscape !== false;
        if (permitido) fechar(estado, opcoes.escapeValue);
      });
    }
    return {
      id,
      overlay,
      dialog: dialogo,
      tituloId,
      close(valor) { fechar(estado, valor); },
      isOpen() { return !estado.fechado && ativo === estado; },
    };
  }

  function confirmar(opcoes = {}) {
    return new Promise((resolver) => {
      const id = opcoes.id || `systemos-confirm-${++sequencia}`;
      let decidido = false;
      const concluir = (valor) => {
        if (decidido) return;
        decidido = true;
        resolver(Boolean(valor));
      };
      const mensagem = opcoes.messageHtml !== undefined
        ? opcoes.messageHtml
        : `<p>${escapar(opcoes.message || '')}</p>`;
      const classeConfirmar = opcoes.danger ? 'danger' : 'primary';
      const conteudo = `${mensagem}`
        + '<div class="actions modal-actions">'
        + `<button type="button" data-modal-action="cancel">${escapar(opcoes.cancelLabel || 'Cancelar')}</button>`
        + `<button type="button" class="${classeConfirmar}" data-modal-action="confirm">${escapar(opcoes.confirmLabel || 'Confirmar')}</button>`
        + '</div>';
      const ctrl = abrir({
        ...opcoes,
        id,
        title: opcoes.title || 'Confirmação',
        content: conteudo,
        initialFocus: opcoes.initialFocus || '[data-modal-action="cancel"]',
        onClose: (valor) => {
          concluir(valor);
          if (typeof opcoes.onClose === 'function') opcoes.onClose(valor);
        },
      });
      if (!ctrl) {
        concluir(false);
        return;
      }
      const cancelar = ctrl.dialog?.querySelector?.('[data-modal-action="cancel"]');
      const confirmarBotao = ctrl.dialog?.querySelector?.('[data-modal-action="confirm"]');
      cancelar?.addEventListener?.('click', () => ctrl.close(false));
      confirmarBotao?.addEventListener?.('click', () => ctrl.close(true));
    });
  }

  global.SystemOSModal = {
    open: abrir,
    confirm: confirmar,
    close() { if (ativo) fechar(ativo, ativo.opcoes.escapeValue); },
    isOpen() { return Boolean(ativo); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
