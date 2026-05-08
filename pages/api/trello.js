export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { apiKey, token, boardId } = req.body;
  if (!apiKey || !token || !boardId) return res.status(400).json({ error: 'Missing credentials' });
  const base = 'https://api.trello.com/1';
  try {
    const [cardsRes, boardRes, listsRes] = await Promise.all([
      fetch(`${base}/boards/${boardId}/cards?key=${apiKey}&token=${token}&fields=name,idList,labels`),
      fetch(`${base}/boards/${boardId}?key=${apiKey}&token=${token}&fields=name`),
      fetch(`${base}/boards/${boardId}/lists?key=${apiKey}&token=${token}&fields=name`)
    ]);
    if (!cardsRes.ok) {
      const text = await cardsRes.text();
      return res.status(cardsRes.status).json({ error: `Trello error ${cardsRes.status}: ${text}` });
    }
    const [cards, board, lists] = await Promise.all([cardsRes.json(), boardRes.json(), listsRes.json()]);
    const deliveryListIds = lists.filter(l => l.name.trim().toLowerCase().includes('fitting')).map(l => l.id);
    const filteredCards = cards.filter(card => {
      if (!deliveryListIds.includes(card.idList)) return false;
      if (card.labels && card.labels.some(l => { const ln = l.name.trim().toLowerCase(); return ln.includes('patient owns') || ln.includes('cancel'); })) return false;
      return true;
    });
    res.status(200).json({ cards: filteredCards, boardName: board.name, totalCards: cards.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
