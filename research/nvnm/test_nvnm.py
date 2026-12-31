import unittest,tempfile,struct
from unittest.mock import patch
import safety
from safety import *
from inference import job,compare,models,setup
from report import stats,simulation
from campaign import exclusive
class Tests(unittest.TestCase):
    def test_statistics(self):
        self.assertEqual(stats([4,1,3,6,2])['median'],3)
        self.assertIsNone(stats([1])['sd'])
        self.assertEqual(stats(range(1,101))['p95'],95)
        self.assertIsNone(stats([None]))
        self.assertEqual(stats([7]*5)['ci95'],[7,7])
    def test_thresholds(self):
        s=dict(available=reserve,commit=GB,limit=10*GB,diskFree=freeFloor)
        with patch.object(safety,'stop',home/'absent-in-tests'):
            self.assertIsNone(reason(s))
            self.assertEqual(reason(s,1),'physical reserve')
            self.assertEqual(reason(dict(s,diskFree=0)),'disk floor')
            self.assertEqual(reason(dict(s,commit=10*GB)),'commit ceiling')
        with patch.object(safety,'budget',0):self.assertRaises(RuntimeError,space,1)
    def test_inputs(self):
        with tempfile.TemporaryDirectory(dir=home) as d:
            p=Path(d)/'bad.gguf'
            self.assertRaises(FileNotFoundError,stage,p)
            for b in [b'GGUF',b'data'*20,b'GGUF\x02\0\0\0']:
                p.write_bytes(b);self.assertRaises(ValueError,stage,p)
            self.assertRaises(ValueError,job,'dense','C')
            self.assertRaises(ValueError,job,'dense','A',n=999999)
    def test_truncated_v3(self):
        with tempfile.TemporaryDirectory(dir=home) as d, patch('inference.home',Path(d)):
            staged=Path(d)/'models'
            staged.mkdir()
            (staged/models['dense'][0]).write_bytes(b'GGUF\x03\0\0\0')
            with self.assertRaisesRegex(ValueError,'fingerprint'):setup('dense')
            with self.assertRaises(FileNotFoundError):setup('sparse')
    def test_emergency(self):
        with tempfile.TemporaryDirectory(dir=home) as d, patch.object(safety,'stop',Path(d)/'STOP'):
            safety.stop.touch()
            self.assertEqual(reason(snap()),'manual stop')
            with self.assertRaisesRegex(RuntimeError,'manual stop'):ready(MB,0)
    def test_equivalence(self):
        with tempfile.TemporaryDirectory(dir=home) as d:
            a=Path(d)/'a';b=Path(d)/'b'
            x=struct.pack('<4sII6f',b'NXLG',6,1,1,2,3,4,5,6);a.write_bytes(x);b.write_bytes(x)
            self.assertTrue(compare(a,b,1)['exact'])
            b.write_bytes(x[:8]+struct.pack('<I6f',2,8,2,3,4,5,6))
            c=compare(a,b,1)
            self.assertEqual((c['firstDifferentToken'],c['maxAbs'],c['top5Overlap']),(0,7,.8))
            b.write_bytes(x[:-1]);self.assertRaises(ValueError,compare,a,b,1)
    def test_recovery(self):
        with tempfile.TemporaryDirectory(dir=home) as d:
            p=Path(d)/'status.json';write(p,dict(good=True))
            self.assertRaises(ValueError,write,p,dict(bad=float('nan')))
            self.assertTrue(json.loads(p.read_bytes())['good'])
            write(p,dict(recovered=True));self.assertTrue(json.loads(p.read_bytes())['recovered'])
        with exclusive():
            with self.assertRaises(OSError):
                with exclusive():pass
        with exclusive():pass
    def test_replay(self):
        rows=list(simulation());self.assertEqual(len(rows),135)
        self.assertTrue(all(0<=x['hitRate']<1 for x in rows))
        self.assertGreater(rows[8]['hitRate'],rows[0]['hitRate'])
if __name__=='__main__':unittest.main()
