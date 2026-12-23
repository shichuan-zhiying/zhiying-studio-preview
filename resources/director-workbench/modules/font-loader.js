/* Optional web fonts must not block the editor scripts. */
(function(){const link=document.getElementById('optionalFonts');if(!link)return;const apply=()=>{link.media='all';};link.addEventListener('load',apply,{once:true});if(link.sheet)apply();})();
