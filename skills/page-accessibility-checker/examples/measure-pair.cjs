// Example for a supplied pair of colours. Replace these inputs with the pair to measure.
module.exports = async function ({ openToolbar }) {
  const ui = await openToolbar();
  await ui.evaluate(`document.querySelector('#contrastTools > summary').click();
    document.querySelector('#manual > summary').click();
    document.querySelector('#label').value = 'Provided normal text pair';
    document.querySelector('#foreground').value = '#999999';
    document.querySelector('#background').value = '#ffffff';
    document.querySelector('#background').dispatchEvent(new Event('input', {bubbles:true}));`);
  await ui.click('saveMeasurement');
  await ui.wait("document.querySelector('#results li') !== null", 'saved measurement');
  return ui.evaluate("document.querySelector('#results').innerText");
};
