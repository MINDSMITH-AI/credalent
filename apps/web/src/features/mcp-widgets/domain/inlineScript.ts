/** A script as inline `<script>` text: `</script` in any case would end the element early, so its `/` is escaped. */
export const inlineScript = (js: string) => js.replace(/<\/script/gi, '<\\/script');
