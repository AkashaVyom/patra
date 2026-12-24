// The kinds of documents, their fields and their fixed words in each language.
export const KINDS = {
  quotation: { name: 'Quotation', icon: 'quote', about: 'Items, prices and a date until when they are valid', prefix: 'Q', private: true },
  invoice: { name: 'Invoice', icon: 'invoice', about: 'Items, GST, amount in words and how to pay', prefix: 'INV', private: true },
  receipt: { name: 'Receipt', icon: 'receipt', about: 'Proof that you received a payment', prefix: 'R', private: true },
  proposal: { name: 'Proposal', icon: 'proposal', about: 'Cover, your text, prices and signatures', prefix: 'P' },
  brochure: { name: 'Brochure', icon: 'brochure', about: 'One page about a product, with a picture', prefix: 'B', public: true },
  letter: { name: 'Letter', icon: 'letter', about: 'A letter on your letterhead', prefix: 'L' },
  certificate: { name: 'Certificate', icon: 'certificate', about: 'For courses, workshops and internships', prefix: 'C' },
  report: { name: 'Report', icon: 'report', about: 'Cover, contents and many pages, for research and plans', prefix: 'RD' },
};
export const LANGS = { en: 'English', te: 'తెలుగు', hi: 'हिन्दी' };

const en = {
  quotation: 'Quotation', invoice: 'Invoice', receipt: 'Receipt', page: 'Page', to: 'For', from: 'From', number: 'Number', date: 'Date', validUntil: 'Valid until', payBefore: 'Pay before', paidBy: 'Paid by', forWhat: 'For',
  no: 'No.', item: 'Item', qty: 'Qty', rate: 'Rate', gst: 'GST', amount: 'Amount', total: 'Total', discount: 'Discount', beforeTax: 'Before tax', rounding: 'Rounding', toPay: 'To pay', words: 'In words', pay: 'How to pay', received: 'Received with thanks', price: 'Price', contents: 'Contents',
  verifyTitle: 'Check that this document is real', verifyText: 'Scan the code, or open the address and type the code:', verifyShort: 'Scan to check', certify: 'This is to certify that', customer: 'For the customer, name and date',
};
const te = {
  quotation: 'కొటేషన్', invoice: 'ఇన్‌వాయిస్', receipt: 'రసీదు', page: 'పేజీ', to: 'ఎవరికి', from: 'ఎవరి నుండి', number: 'నంబర్', date: 'తేదీ', validUntil: 'చెల్లుబాటు తేదీ', payBefore: 'చెల్లించవలసిన తేదీ', paidBy: 'చెల్లింపు విధానం', forWhat: 'దేనికోసం',
  no: 'నం.', item: 'వివరాలు', qty: 'పరిమాణం', rate: 'ధర', gst: 'GST', amount: 'మొత్తం', total: 'మొత్తం', discount: 'తగ్గింపు', beforeTax: 'పన్నుకు ముందు', rounding: 'సర్దుబాటు', toPay: 'చెల్లించవలసినది', words: 'అక్షరాలలో', pay: 'ఎలా చెల్లించాలి', received: 'కృతజ్ఞతలతో స్వీకరించాము', price: 'ధర', contents: 'విషయ సూచిక',
  verifyTitle: 'ఈ పత్రం నిజమైనదో కాదో చూడండి', verifyText: 'QR కోడ్ స్కాన్ చేయండి, లేదా ఈ చిరునామా తెరిచి కోడ్ టైప్ చేయండి:', verifyShort: 'స్కాన్ చేసి చూడండి', certify: 'ఈ ధృవపత్రం వీరికి ఇవ్వడమైనది', customer: 'కస్టమర్ పేరు, తేదీ',
};
const hi = {
  quotation: 'कोटेशन', invoice: 'इनवॉइस', receipt: 'रसीद', page: 'पृष्ठ', to: 'किसके लिए', from: 'किसकी ओर से', number: 'नंबर', date: 'तारीख', validUntil: 'मान्य तिथि', payBefore: 'भुगतान की अंतिम तिथि', paidBy: 'भुगतान का तरीका', forWhat: 'किसलिए',
  no: 'क्र.', item: 'विवरण', qty: 'मात्रा', rate: 'दर', gst: 'GST', amount: 'राशि', total: 'कुल', discount: 'छूट', beforeTax: 'कर से पहले', rounding: 'पूर्णांकन', toPay: 'कुल देय', words: 'शब्दों में', pay: 'भुगतान कैसे करें', received: 'धन्यवाद सहित प्राप्त', price: 'कीमत', contents: 'विषय सूची',
  verifyTitle: 'जाँचें कि यह दस्तावेज़ असली है', verifyText: 'QR कोड स्कैन करें, या यह पता खोलकर कोड लिखें:', verifyShort: 'जाँचने के लिए स्कैन करें', certify: 'यह प्रमाणित किया जाता है कि', customer: 'ग्राहक का नाम और तारीख',
};
export const LABELS = { en, te, hi };
const MONTHS = {
  te: ['జనవరి', 'ఫిబ్రవరి', 'మార్చి', 'ఏప్రిల్', 'మే', 'జూన్', 'జూలై', 'ఆగస్టు', 'సెప్టెంబర్', 'అక్టోబర్', 'నవంబర్', 'డిసెంబర్'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
};
export function dayIn(iso, lang, english) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return MONTHS[lang] && y && m && d ? `${d} ${MONTHS[lang][m - 1]} ${y}` : english;
}
