/* CalamaroOS — musica di sottofondo, uguale su tutte le pagine.
 * - Parte solo se la chiedi (tasto ♪ in basso a destra).
 * - Si ricorda accesa/spenta e il punto del brano: cambiando pagina riprende da lì, non da capo.
 *   Se il browser non lascia ripartire il suono da solo, il tasto lampeggia: un tocco e riprende.
 * - Il brano si scarica intero in sottofondo, così una rete che va e viene non lo tronca;
 *   si sente sempre fino alla fine prima di ricominciare.
 * - Mentre suona, i link interni al sito non ricaricano la pagina: si sostituisce solo il contenuto,
 *   così la musica non si interrompe (indirizzo e tasto «indietro» funzionano come sempre).
 *   Se qualcosa va storto si torna al caricamento normale della pagina.
 * Uso: <script src="musica.js" defer></script> (dalle sottocartelle: ../musica.js).
 */
(function () {
    'use strict';
    const CHIAVE = 'calamaroos-musica';
    const VALIDO_MS = 30 * 60 * 1000;          // dopo 30 minuti di assenza si riparte da capo
    const script = document.currentScript;
    const base = script ? script.src.replace(/musica\.js(\?.*)?$/, '') : '';

    const stile = document.createElement('style');
    stile.textContent = `
        .tasto-musica { position: fixed; right: 16px; bottom: 16px; z-index: 60; width: 52px; height: 52px; border-radius: 50%;
            display: grid; place-items: center; font-size: 1.5rem; line-height: 1; cursor: pointer; font-family: inherit;
            background: rgba(7,36,51,0.92); color: #E6F2F0; border: 1.5px solid rgba(230,242,240,0.3); box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
        .tasto-musica:hover { border-color: #3FD8C8; }
        .tasto-musica:focus-visible { outline: 3px solid #F2C46B; outline-offset: 3px; }
        .tasto-musica[aria-pressed="true"] { background: #3FD8C8; color: #032228; border-color: #3FD8C8; }
        .tasto-musica[aria-pressed="false"]::after { content: ''; position: absolute; width: 30px; height: 2px; background: currentColor; transform: rotate(-45deg); opacity: 0.8; }
        @keyframes musica-attesa { 0%, 100% { box-shadow: 0 0 0 0 rgba(63,216,200,0.6); } 50% { box-shadow: 0 0 0 10px rgba(63,216,200,0); } }
        .tasto-musica.in-attesa { border-color: #3FD8C8; animation: musica-attesa 1.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .tasto-musica.in-attesa { animation: none; } }`;
    document.head.appendChild(stile);

    const audio = document.createElement('audio');
    audio.preload = 'metadata';                 // solo l'intestazione (pochi KB): il primo tocco parte prima
    audio.src = base + 'musica.mp3';
    const tasto = document.createElement('button');
    tasto.type = 'button';
    tasto.className = 'tasto-musica';
    tasto.id = 'musica';
    tasto.textContent = '♪';
    document.body.appendChild(tasto);
    document.body.appendChild(audio);

    let ultimo = 0, intero = false, scaricando = false, salvato = 0, blobUrl = null, vuole = false, timer = 0;
    const en = () => document.body.classList.contains('en');

    function leggi() { try { return JSON.parse(localStorage.getItem(CHIAVE)) || {}; } catch (e) { return {}; } }
    function salva(on) {
        try { localStorage.setItem(CHIAVE, JSON.stringify({ on: on, t: ultimo, at: Date.now() })); } catch (e) {}
    }
    function etichetta(stato) {                 // 'on' | 'off' | 'attesa'
        const on = stato === 'on';
        tasto.setAttribute('aria-pressed', on ? 'true' : 'false');
        tasto.classList.toggle('in-attesa', stato === 'attesa');
        tasto.setAttribute('aria-label', en() ? 'Music' : 'Musica');
        tasto.title = stato === 'attesa' ? (en() ? 'Music: tap to continue' : 'Musica: tocca per riprendere')
                    : en() ? (on ? 'Music: off' : 'Music: on') : (on ? 'Musica: spegni' : 'Musica: accendi');
    }
    // Il brano intero si scarica in sottofondo, ma prende il posto dello streaming solo
    // quando non si sente: a musica spenta, alla fine del brano o se la rete si interrompe.
    // Cambiarlo mentre suonava faceva incespicare l'avvio (Mex, 21/12).
    function usaIntero(riparti) {
        if (intero || !blobUrl) return false;
        const t = audio.currentTime || ultimo;
        audio.src = blobUrl;
        intero = true;
        audio.addEventListener('loadedmetadata', () => {
            try { audio.currentTime = t; } catch (e) {}
            if (riparti) audio.play().catch(() => {});
        }, { once: true });
        return true;
    }
    function scaricaIntero() {
        if (intero || blobUrl || scaricando || !window.fetch) return;
        scaricando = true;
        fetch(base + 'musica.mp3').then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(b => {
            blobUrl = URL.createObjectURL(b);
            if (audio.paused) usaIntero(vuole);         // spenta, o ferma per la rete: si cambia subito
        }).catch(() => {}).finally(() => { scaricando = false; });
    }
    function scaricaDopo() {                        // nei primi secondi la banda va tutta allo streaming
        clearTimeout(timer);
        timer = setTimeout(scaricaIntero, 12000);
    }
    function suona(da) {
        vuole = true;
        if (da > 0) {
            const vai = () => { try { audio.currentTime = da; } catch (e) {} };
            if (audio.readyState >= 1) vai(); else audio.addEventListener('loadedmetadata', vai, { once: true });
        }
        return audio.play().then(() => { etichetta('on'); salva(true); scaricaDopo(); });
    }

    audio.addEventListener('timeupdate', () => {
        if (audio.currentTime > 0) ultimo = audio.currentTime;
        if (!audio.paused && Date.now() - salvato > 1000) { salvato = Date.now(); salva(true); }
    });
    audio.addEventListener('ended', () => {
        // Fine vera: si ricomincia dall'inizio. Fine anticipata (rete persa): si riprende da dove era.
        const vera = audio.duration && isFinite(audio.duration) && ultimo >= audio.duration - 2;
        ultimo = vera ? 0 : ultimo;
        if (usaIntero(true)) return;                // il brano intero è pronto: si riparte da lì
        try { audio.currentTime = ultimo; } catch (e) {}
        audio.play().catch(() => etichetta('off'));
        if (!vera) scaricaIntero();
    });
    audio.addEventListener('error', () => { if (!intero && !usaIntero(vuole)) scaricaIntero(); });
    window.addEventListener('pagehide', () => { if (!audio.paused) salva(true); });

    tasto.addEventListener('click', () => {
        if (audio.paused) { suona(ultimo).catch(() => etichetta('off')); }
        else { vuole = false; audio.pause(); etichetta('off'); salva(false); usaIntero(false); }
    });


    // ---- Cambio pagina senza interrompere la musica ----
    function interno(a) {
        if (!a || !a.href || (a.target && a.target !== '_self') || a.hasAttribute('download')) return null;
        let u; try { u = new URL(a.href, location.href); } catch (e) { return null; }
        if (u.origin !== location.origin) return null;
        if (u.pathname === location.pathname) return null;               // solo un #salto nella stessa pagina
        if (!/(\.html|\/)$/.test(u.pathname)) return null;               // file da scaricare, immagini…
        return u;
    }
    function esegui(vecchio, urlPagina) {
        const nuovo = document.createElement('script');
        for (const at of vecchio.attributes) if (at.name !== 'src') nuovo.setAttribute(at.name, at.value);
        if (vecchio.getAttribute('src')) nuovo.src = new URL(vecchio.getAttribute('src'), urlPagina).href;
        else nuovo.textContent = '{\n' + vecchio.textContent + '\n}';   // blocco: niente doppie dichiarazioni
        return nuovo;
    }
    function applica(doc, url) {
        document.title = doc.title;
        [...document.head.children].forEach(n => { if (n !== stile) n.remove(); });
        [...doc.head.children].forEach(n => { if (n.tagName !== 'SCRIPT') document.head.insertBefore(document.importNode(n, true), stile); });
        document.body.className = doc.body.className;
        [...document.body.childNodes].forEach(n => { if (n !== tasto && n !== audio) n.remove(); });
        const copia = document.importNode(doc.body, true);
        const script = [];
        copia.querySelectorAll('script').forEach(sc => {
            const src = sc.getAttribute('src') || '';
            const segnaposto = document.createComment('script');
            sc.replaceWith(segnaposto);
            if (!/musica\.js(\?.*)?$/.test(src)) script.push([segnaposto, sc]);
        });
        [...copia.childNodes].forEach(n => document.body.insertBefore(n, tasto));
        script.forEach(([segnaposto, sc]) => segnaposto.replaceWith(esegui(sc, url)));
        const h = new URL(url).hash;
        const dest = h && document.getElementById(decodeURIComponent(h.slice(1)));
        if (dest) dest.scrollIntoView(); else window.scrollTo(0, 0);
        etichetta(audio.paused ? 'off' : 'on');
    }
    function vai(url, nuovaVoce) {
        return fetch(url, { credentials: 'same-origin' }).then(r => {
            if (!r.ok || !(r.headers.get('content-type') || '').includes('text/html')) throw new Error(r.status);
            return r.text();
        }).then(testo => {
            const doc = new DOMParser().parseFromString(testo, 'text/html');
            if (nuovaVoce) history.pushState({ calamaro: true }, '', url);
            applica(doc, url);
        }).catch(() => { location.href = url; });
    }
    document.addEventListener('click', e => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (audio.paused || !window.fetch || !window.DOMParser || !history.pushState) return;   // musica spenta: navigazione normale
        const a = e.target.closest && e.target.closest('a');
        const u = interno(a);
        if (!u) return;
        e.preventDefault();
        vai(u.href, true);
    });
    try { history.replaceState({ calamaro: true }, ''); } catch (e) {}
    window.addEventListener('popstate', ev => {
        if (!ev.state || !ev.state.calamaro) return;
        if (audio.paused) location.reload(); else vai(location.href, false);
    });

    // La lingua può cambiare dopo: l'etichetta del tasto la segue.
    new MutationObserver(() => etichetta(tasto.classList.contains('in-attesa') ? 'attesa' : (audio.paused ? 'off' : 'on')))
        .observe(document.body, { attributes: true, attributeFilter: ['class'] });

    // Arrivo su una pagina: se la musica era accesa, si prova a riprendere dal punto salvato.
    const s = leggi();
    if (s.on && s.at && Date.now() - s.at < VALIDO_MS) {
        ultimo = s.t || 0;
        suona(ultimo).catch(() => etichetta('attesa'));
    } else {
        etichetta('off');
    }
})();
