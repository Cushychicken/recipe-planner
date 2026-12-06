const {test} = require('node:test');
const assert = require('node:assert/strict');
const {restoreChoices, chooseRandom, toggleLeftovers, dayContents} = require('../scripts/planner-client.js');
const catalog = [
  {id:'a', enabled:true, shopping:[{item:'apples'}]},
  {id:'b', enabled:true, shopping:[{item:'beef'}]},
  {id:'c', enabled:true, shopping:[{item:'carrots'}]},
  {id:'d', enabled:false, shopping:[]}
];
const initial = [{kind:'recipe',recipe_id:'a'},{kind:'recipe',recipe_id:'b'}];

test('random changes this day and avoids other days and disabled recipes', () => {
  assert.deepEqual(chooseRandom(catalog,initial,0,()=>0),{kind:'recipe',recipe_id:'c'});
  assert.equal(initial[0].recipe_id,'a');
  assert.equal(initial[1].recipe_id,'b');
});
test('random selection relaxes duplicate avoidance when the pool is exhausted', () => {
  assert.equal(chooseRandom(catalog.slice(0,2),initial,0,()=>0).recipe_id,'b');
  assert.equal(chooseRandom(catalog.slice(0,1),initial,0),null);
});
test('leftovers supersedes the recipe and produces no groceries', () => {
  const choice=toggleLeftovers(initial[0],initial[0]);
  assert.equal(choice.kind,'leftovers');
  assert.deepEqual(dayContents(choice,catalog).shopping,[]);
  assert.equal(dayContents(choice,catalog).name,'Leftovers / takeout');
  assert.deepEqual(toggleLeftovers(choice,initial[0]),initial[0]);
});
test('recipe choices expose only that recipe’s shopping list', () => {
  assert.deepEqual(dayContents(initial[0],catalog).shopping,[{item:'apples'}]);
  assert.deepEqual(dayContents(initial[1],catalog).shopping,[{item:'beef'}]);
});
test('reload retains valid choices and repairs malformed or deleted recipe IDs', () => {
  const saved=[{kind:'leftovers',recipe_id:'a'},{kind:'recipe',recipe_id:'c'}];
  assert.deepEqual(restoreChoices(JSON.parse(JSON.stringify(saved)),initial,catalog),saved);
  assert.deepEqual(restoreChoices([{kind:'recipe',recipe_id:'deleted'},null],initial,catalog),initial);
  assert.deepEqual(restoreChoices(null,initial,catalog),initial);
});
const {moveChoice, searchRecipes} = require('../scripts/planner-client.js');
test('moving a dinner swaps it with the target day without mutating the plan', () => {
  const week=[{kind:'recipe',recipe_id:'a'},{kind:'leftovers',recipe_id:'b'},{kind:'empty'}];
  assert.deepEqual(moveChoice(week,0,2),[{kind:'empty'},{kind:'leftovers',recipe_id:'b'},{kind:'recipe',recipe_id:'a'}]);
  assert.equal(week[0].recipe_id,'a');
  assert.deepEqual(moveChoice(week,1,1),week);
  assert.deepEqual(moveChoice(week,0,9),week);
});
test('search matches every word in name or reference, skips disabled, ranks name prefixes and ready recipes first', () => {
  const recipes=[
    {id:'1',name:'Greek Meatballs in Tomato Sauce',reference:'MTN · p. 49',enabled:true,verified:true},
    {id:'2',name:'Pork Tamale Pie',reference:'CI · p. 145',enabled:true,verified:true},
    {id:'3',name:'Greek Chicken/Potato Traybake',reference:'MTN · p. 51',enabled:true,verified:false},
    {id:'4',name:'Spicy Greek Pork',reference:'MTN',enabled:true,verified:true},
    {id:'5',name:'Greek Salad',reference:'NYT',enabled:false,verified:true},
    {id:'6',name:'Jalapeño Poppers',reference:'NYT',enabled:true,verified:true},
  ];
  assert.deepEqual(searchRecipes(recipes,'greek').map(r=>r.id),['1','3','4']);
  assert.deepEqual(searchRecipes(recipes,'pork ci').map(r=>r.id),['2']);
  assert.deepEqual(searchRecipes(recipes,'jalapeno').map(r=>r.id),['6']);
  assert.equal(searchRecipes(recipes,'').length,5);
  assert.equal(searchRecipes(recipes,'',2).length,2);
});
