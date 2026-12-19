// Unit test for leaving a lobby (lib/game.js leave) with DynamoDB stubbed: every one of the player's sockets must
// forget the game, or a tab left open could still answer in it (submitAnswer trusts the socket's cached seat).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'unit-test-secret-0123456789abcdef0123456789abcdef';
for (const t of ['USERS', 'GAMES', 'GAMEPLAY', 'CONNECTIONS']) process.env[`${t}_TABLE`] ??= `test-${t.toLowerCase()}`;
const { ddb } = await import('../backend/src/lib/db.js');
const { leave } = await import('../backend/src/lib/game.js');

test('leaving a lobby clears the game from every socket of that player', async () => {
  const code = 'ABC234';
  const sockets = [
    { connectionId: 'tab1', userId: 'p1', gameCode: code, seat: 3 },
    { connectionId: 'tab2', userId: 'p1', gameCode: code, seat: 3 },
    { connectionId: 'tab3', userId: 'p1', gameCode: 'OTHER9', seat: 1 }, // another game: left alone
  ];
  const cleared = [];
  const real = ddb.send;
  ddb.send = async (cmd) => {
    const name = cmd.constructor.name;
    const input = cmd.input;
    if (name === 'GetCommand') {
      if (input.TableName === process.env.GAMES_TABLE) return { Item: { code, status: 'lobby', hostId: 'host' } };
      if (input.Key?.sk === 'L') return { Item: { open: true } };
      return {};
    }
    if (name === 'QueryCommand') return { Items: input.IndexName === 'byUser' ? sockets : [] };
    if (name === 'UpdateCommand' && input.TableName === process.env.CONNECTIONS_TABLE) cleared.push(input.Key.connectionId);
    return { Attributes: {} };
  };
  try {
    await leave({ id: 'p1', currentGame: code }, {}, { connectionId: 'tab1', defer: () => {} });
  } finally {
    ddb.send = real;
  }
  assert.deepEqual(cleared.sort(), ['tab1', 'tab2']);
});
