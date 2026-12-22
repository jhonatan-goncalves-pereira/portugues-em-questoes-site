# UTM até o checkout na página externa do e-book

**Depende do Jhon:** a página `https://questoes-portugues.vercel.app/` fica fora deste repositório. O app manda para lá:

`utm_source=app&utm_medium=quiz&utm_campaign=peq_app_ebook&utm_content=<origem>.<campanha do 1º acesso>`, mais `src`/`sck` do anúncio quando existem.

Se os botões de compra dessa página apontam para `https://pay.kiwify.com.br/dycCxLD` **sem repassar a query**, a Kiwify registra a venda sem origem e não dá para saber que veio do app.

## Como conferir (2 minutos)

1. Abra `https://questoes-portugues.vercel.app/?utm_source=app&utm_campaign=peq_app_teste&src=teste`.
2. Toque em "comprar" e veja a URL do checkout. Se ela tiver `utm_campaign=peq_app_teste` e `src=teste`, está ok. Se não tiver, cole o script abaixo.

## Script para colar antes de `</body>` na página externa

É o mesmo que já roda em `index.html` e `gratis.html` deste repo. Não muda preço nem produto: só acrescenta à URL do checkout os parâmetros com que a pessoa chegou.

```html
<script>
(function(){try{
  var K=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','src','sck'];
  var p=new URLSearchParams(location.search),o={};
  K.forEach(function(k){var v=p.get(k);if(v)o[k]=v.slice(0,200)});
  if(Object.keys(o).length)sessionStorage.setItem('peq_origem_site',JSON.stringify(o));
  else{try{o=JSON.parse(sessionStorage.getItem('peq_origem_site'))||{}}catch(e){o={}}}
  if(!Object.keys(o).length)return;
  Array.prototype.forEach.call(document.querySelectorAll('a[href*="pay.kiwify.com.br"]'),function(a){
    var u=new URL(a.href);
    K.forEach(function(k){if(o[k]&&!u.searchParams.get(k))u.searchParams.set(k,o[k])});
    a.href=u.toString();
  });
}catch(e){}})();
</script>
```

Na Kiwify, a venda aparece com `utm_campaign=peq_app_ebook` nos relatórios de UTM e com `src`/`sck` no rastreamento.
