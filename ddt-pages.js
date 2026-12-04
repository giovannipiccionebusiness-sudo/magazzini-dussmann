/* One DDT, one PDF. All conversion takes place on this device. */
var DDTPages = (() => {
  const MAX_PAGES = 30, MAX_FILE = 20 * 1024 * 1024, MAX_INPUT = 60 * 1024 * 1024;
  const MAX_OUTPUT = 7 * 1024 * 1024;
  function library() {
    if (!window.PDFLib) throw new Error('Preparazione PDF non disponibile. Ricarica l’app.');
    return window.PDFLib.PDFDocument;
  }
  async function inspect(file) {
    if (!file.size || file.size > MAX_FILE) throw new Error('Ogni file deve essere leggibile e non superare 20 MB.');
    const pdf = file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name));
    if (pdf) {
      let doc;
      try { doc = await library().load(await file.arrayBuffer()); }
      catch { throw new Error('Il PDF «' + file.name + '» non è leggibile o è protetto da password.'); }
      const count = doc.getPageCount();
      if (!count || count > MAX_PAGES) throw new Error('Il DDT può contenere al massimo 30 pagine.');
      return {file, pdf:true, count};
    }
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Scegli foto JPEG, PNG, WebP oppure PDF.');
    const url = URL.createObjectURL(file);
    try {
      const image = new Image(); image.src = url; await image.decode();
      const width = image.naturalWidth, height = image.naturalHeight;
      if (!width || !height || width * height > 40000000) throw new Error('Foto troppo grande. Scegli una foto fino a 40 megapixel.');
      return {file, pdf:false, count:1, width, height};
    } finally { URL.revokeObjectURL(url); }
  }
  function checkCollection(pages) {
    if (!pages.length) throw new Error('Aggiungi almeno una pagina del DDT.');
    if (pages.reduce((n,p) => n + p.count, 0) > MAX_PAGES) throw new Error('Il DDT può contenere al massimo 30 pagine.');
    if (pages.reduce((n,p) => n + p.file.size, 0) > MAX_INPUT) throw new Error('I file selezionati superano 60 MB. Scegli file più piccoli.');
  }
  async function jpeg(file, budget) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image(); image.src = url; await image.decode();
      for (const [edge,quality] of [[3200,.97],[2800,.95],[2400,.93],[2000,.91]]) {
        const scale = Math.min(1, edge / Math.max(image.naturalWidth,image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1,Math.round(image.naturalWidth*scale)); canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',quality));
        canvas.width = canvas.height = 1;
        if (blob && blob.size <= budget) return new Uint8Array(await blob.arrayBuffer());
      }
      throw new Error('Il PDF sarebbe troppo grande per mantenere le foto leggibili. Usa foto più leggere oppure un PDF già ottimizzato.');
    } finally { URL.revokeObjectURL(url); }
  }
  async function build(pages, progress = () => {}) {
    checkCollection(pages);
    // Keep an existing PDF intact, including its text and original page sizes.
    if (pages.length === 1 && pages[0].pdf) {
      if (pages[0].file.size > MAX_OUTPUT) throw new Error('Il PDF supera 7 MB. Scegli un PDF più piccolo.');
      return pages[0].file;
    }
    const PDFDocument = library(), doc = await PDFDocument.create();
    doc.setTitle('DDT'); doc.setProducer('Magazzini Dussmann');
    const pdfBytes = pages.filter(p => p.pdf).reduce((n,p) => n+p.file.size,0);
    const images = pages.filter(p => !p.pdf).length;
    const budget = Math.floor((MAX_OUTPUT - pdfBytes - 160000) / Math.max(1,images));
    if (images && budget < 80000) throw new Error('I PDF selezionati lasciano troppo poco spazio alle foto. Scegli file più piccoli.');
    for (let i=0;i<pages.length;i++) {
      const entry = pages[i]; progress(i+1,pages.length);
      if (entry.pdf) {
        const source = await PDFDocument.load(await entry.file.arrayBuffer());
        const copied = await doc.copyPages(source,source.getPageIndices());
        copied.forEach(page => doc.addPage(page));
      } else {
        const image = await doc.embedJpg(await jpeg(entry.file,budget));
        const size = image.width > image.height ? [841.89,595.28] : [595.28,841.89];
        const page = doc.addPage(size), scale = Math.min(size[0]/image.width,size[1]/image.height);
        const width = image.width*scale, height = image.height*scale;
        page.drawImage(image,{x:(size[0]-width)/2,y:(size[1]-height)/2,width,height});
      }
    }
    const bytes = await doc.save();
    if (bytes.length > MAX_OUTPUT) throw new Error('Il PDF supera 7 MB. Scegli file più piccoli: le pagine sono state mantenute.');
    return new File([bytes],'DDT.pdf',{type:'application/pdf'});
  }
  return {inspect,checkCollection,build};
})();
