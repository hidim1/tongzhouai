import io
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from assistant_images import generate_assistant_image

class AssistantImagesTest(unittest.TestCase):
    def test_portrait_alpha_references_and_no_equipment_prompt(self):
        with tempfile.TemporaryDirectory() as d:
            b=io.BytesIO();Image.new('RGBA',(256,384),(0,120,255,60)).save(b,'PNG')
            seen=[]
            def call(prompt,**kwargs):
                seen.append((prompt,kwargs));return b.getvalue(),None
            target=Path(d)/'result.png'
            result=generate_assistant_image({'target':str(target),'description':'A blue boat','layout':'portrait','references':['data:image/png;base64,fixture']},{'IMAGE_API_KEY':'fixture'},call)
            self.assertEqual(result,{'width':256,'height':384});self.assertEqual(len(seen),1)
            self.assertEqual(seen[0][0],'A blue boat');self.assertEqual(seen[0][1]['size'],'1024x1536')
            with Image.open(target) as im:self.assertEqual(im.mode,'RGBA');self.assertEqual(im.getpixel((0,0))[3],60)
    def test_no_arbitrary_reference_urls_or_empty_images(self):
        for refs in [['http://127.0.0.1/private'],['file:///private'],[4]]:
            with self.assertRaises(ValueError):generate_assistant_image({'target':'unused','description':'image','layout':'square','references':refs},{'IMAGE_API_KEY':'fixture'})
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(Exception):generate_assistant_image({'target':str(Path(d)/'result.png'),'description':'image','layout':'square'},{'IMAGE_API_KEY':'fixture'},lambda *a,**k:(b'not image',None))
            self.assertFalse((Path(d)/'result.png').exists())

if __name__=='__main__':unittest.main()
