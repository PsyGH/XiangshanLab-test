import test from 'node:test'
import assert from 'node:assert/strict'
import {buildPlanning, validatePlan} from './plans.mjs'

const valid = {pr:1,reviewedSha:'a'.repeat(40),title:'Example',mode:'whole',tasks:[{
  subtask:null,title:'Review the whole PR',goal:'Review all changes',difficulty:'低',points:10,acceptance:['Record a conclusion']
}]}

test('loads independently editable review plans', async () => {
  const {outlines,plans}=await buildPlanning()
  assert.ok(Object.keys(outlines).length > 100)
  assert.deepEqual(Object.keys(plans).map(Number).sort((a,b)=>a-b),[2338,3117,3254,3418,3432,3439,3458])
})

test('validates whole and split plan numbering', () => {
  assert.equal(validatePlan(valid,'1.json'),valid)
  assert.throws(()=>validatePlan({...valid,mode:'split'},'1.json'),/at least two numbered tasks/)
  const tasks=[0,2].map(subtask=>({...valid.tasks[0],subtask}))
  assert.throws(()=>validatePlan({...valid,mode:'split',tasks},'1.json'),/consecutive from 0/)
})
