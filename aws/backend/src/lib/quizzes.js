// Quizzes table (HASH id; GSI byOwner: ownerId + updatedAt): quizzes players build themselves ("My quizzes").
//   { id, ownerId, ownerName, title, description, shared, sharingBlocked, questions: [...], questionCount, createdAt, updatedAt }
// A quiz is private to its owner unless `shared`: then anyone with its link can host it (but never read its answers).
// `sharingBlocked` is set when an admin stops the sharing: the owner can't switch it back on, only an admin can.
import crypto from 'node:crypto';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, scanAll, idFromRequest, isConditionFailed, nowIso } from './db.js';
import { env } from './config.js';
import { HttpError } from './errors.js';
import { getUserById } from './users.js';

export const MAX_QUIZZES_PER_USER = 50;

/** What a list shows (no questions). */
export const quizSummary = (q) => ({
  id: q.id,
  title: q.title,
  description: q.description ?? '',
  shared: !!q.shared,
  ownerId: q.ownerId,
  ownerName: q.ownerName,
  questionCount: q.questionCount ?? q.questions?.length ?? 0,
  updatedAt: q.updatedAt,
});

/** Everything, answers included: only ever for the owner. */
export const quizFull = (q) => ({
  ...quizSummary(q), sharingBlocked: !!q.sharingBlocked, questions: q.questions ?? [], createdAt: q.createdAt,
});

export async function getQuiz(id) {
  const res = await ddb.send(new GetCommand({ TableName: env.quizzesTable, Key: { id }, ConsistentRead: true }));
  return res.Item ?? null;
}

/** May `userId` open and host this quiz? Its owner always; anyone else while it is shared and its owner isn't banned. */
export async function canUseQuiz(quiz, userId) {
  if (!quiz) return false;
  if (quiz.ownerId === userId) return true;
  if (!quiz.shared) return false;
  const owner = await getUserById(quiz.ownerId, { consistent: true }); // so a ban counts from the next request on
  return !!owner && !owner.banned;
}

/** The owner's quizzes, most recently edited first. */
export async function listQuizzes(ownerId) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const res = await ddb.send(new QueryCommand({
      TableName: env.quizzesTable,
      IndexName: 'byOwner',
      KeyConditionExpression: 'ownerId = :o',
      ExpressionAttributeValues: { ':o': ownerId },
      ScanIndexForward: false,
      ExclusiveStartKey,
    }));
    items.push(...(res.Items ?? []));
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

export const quizIdFor = (ownerId, requestId) => idFromRequest('quiz', ownerId, requestId);

/**
 * `requestId` (optional, one per "new quiz" form) makes the create idempotent: a save that is sent again because
 * its answer got lost updates the quiz the first one made instead of adding a duplicate.
 */
export async function createQuiz(user, data, requestId = null) {
  const id = requestId ? quizIdFor(user.id, requestId) : crypto.randomUUID();
  const existing = requestId ? await getQuiz(id) : null;
  if (existing && existing.ownerId !== user.id) throw new HttpError(409, 'Please reload the page and try again.');
  if (existing) return updateQuiz(user, id, data);
  // The index is eventually consistent, so a burst of creates could slip one or two past the cap: harmless.
  if ((await listQuizzes(user.id)).length >= MAX_QUIZZES_PER_USER) {
    throw new HttpError(400, `You can keep up to ${MAX_QUIZZES_PER_USER} quizzes. Delete one to make room.`);
  }
  const now = nowIso();
  const item = {
    id, ownerId: user.id, ownerName: user.username, ...data,
    questionCount: data.questions.length, createdAt: now, updatedAt: now,
  };
  try {
    await ddb.send(new PutCommand({
      TableName: env.quizzesTable, Item: item,
      ConditionExpression: 'attribute_not_exists(id) OR ownerId = :o', ExpressionAttributeValues: { ':o': user.id },
    }));
  } catch (err) {
    if (isConditionFailed(err)) throw new HttpError(409, 'Please reload the page and try again.');
    throw err;
  }
  return item;
}

export async function updateQuiz(user, id, data) {
  const existing = await getQuiz(id);
  if (!existing || existing.ownerId !== user.id) throw new HttpError(404, 'Quiz not found');
  const blocked = !!existing.sharingBlocked;
  const item = {
    ...existing, ...data, shared: data.shared && !blocked,
    ownerName: user.username, questionCount: data.questions.length, updatedAt: nowIso(),
  };
  try {
    await ddb.send(new PutCommand({
      TableName: env.quizzesTable, Item: item,
      // This writes the whole item, so it must not undo an admin's block made since the read above.
      ConditionExpression: `ownerId = :o AND ${blocked ? 'sharingBlocked = :b' : '(attribute_not_exists(sharingBlocked) OR sharingBlocked = :b)'}`,
      ExpressionAttributeValues: { ':o': user.id, ':b': blocked },
    }));
  } catch (err) {
    // The quiz was deleted or an admin changed its sharing meanwhile: start over from what is stored now (404 if gone).
    if (isConditionFailed(err)) return updateQuiz(user, id, data);
    throw err;
  }
  return item;
}

// ---------- admin moderation ----------
/** Every quiz, without its questions (admin list). */
export async function listAllQuizzes() {
  const fields = ['id', 'title', 'description', 'shared', 'ownerId', 'ownerName', 'questionCount', 'createdAt', 'updatedAt'];
  return scanAll({
    TableName: env.quizzesTable,
    ProjectionExpression: fields.map((f) => `#${f}`).join(', '),
    ExpressionAttributeNames: Object.fromEntries(fields.map((f) => [`#${f}`, f])),
  });
}

/** Admin: stop sharing someone's quiz, so that the owner can't share it again, or share it and lift that block. */
export async function setShared(id, shared) {
  try {
    const res = await ddb.send(new UpdateCommand({
      TableName: env.quizzesTable, Key: { id },
      UpdateExpression: 'SET #shared = :s, sharingBlocked = :b', ConditionExpression: 'attribute_exists(id)',
      ExpressionAttributeNames: { '#shared': 'shared' }, // a reserved word
      ExpressionAttributeValues: { ':s': shared, ':b': !shared }, ReturnValues: 'ALL_NEW',
    }));
    return res.Attributes;
  } catch (err) {
    if (isConditionFailed(err)) throw new HttpError(404, 'Quiz not found');
    throw err;
  }
}

/** Admin: delete anyone's quiz. Returns the deleted item. */
export async function adminDeleteQuiz(id) {
  try {
    const res = await ddb.send(new DeleteCommand({
      TableName: env.quizzesTable, Key: { id }, ConditionExpression: 'attribute_exists(id)', ReturnValues: 'ALL_OLD',
    }));
    return res.Attributes;
  } catch (err) {
    if (isConditionFailed(err)) throw new HttpError(404, 'Quiz not found');
    throw err;
  }
}

export async function deleteQuiz(user, id) {
  try {
    await ddb.send(new DeleteCommand({
      TableName: env.quizzesTable, Key: { id },
      ConditionExpression: 'ownerId = :o', ExpressionAttributeValues: { ':o': user.id },
    }));
  } catch (err) {
    if (isConditionFailed(err)) throw new HttpError(404, 'Quiz not found');
    throw err;
  }
}
