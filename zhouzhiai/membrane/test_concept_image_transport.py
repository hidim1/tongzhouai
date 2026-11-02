"""Offline transport-policy regression tests; no billable image requests."""
import io
import json
import base64
import unittest
from unittest.mock import patch, Mock
from concept_images import ImageJobs, ImageJobError, secure_image_url, HTTPSOnlyImageRedirect


class Response(io.BytesIO):
    pass


class ImageTransportTests(unittest.TestCase):
    def test_inline_image_needs_no_plain_http_download(self):
        config={'IMAGE_API_KEY':'private-test-key','IMAGE_API_BASE_URL':'https://api.example/v1','IMAGE_MODEL':'test'}
        api=Response(json.dumps({'data':[{'url':'http://images.example:3003/a','b64_json':base64.b64encode(b'image-bytes').decode()}]}).encode())
        with patch('concept_images.urlopen',return_value=api) as generate, patch('concept_images.build_opener') as download:
            raw,url=ImageJobs(config=config)._request_image('synthetic')
        self.assertEqual(json.loads(generate.call_args.args[0].data)['response_format'],'b64_json')
        self.assertEqual(raw,b'image-bytes')
        self.assertIsNone(url)
        download.assert_not_called()

    def test_advertised_http_image_uses_https_without_api_credentials(self):
        config={'IMAGE_API_KEY':'private-test-key','IMAGE_API_BASE_URL':'https://api.example/v1','IMAGE_MODEL':'test'}
        opener=Mock()
        opener.open.return_value=Response(b'image-bytes')
        api=Response(json.dumps({'data':[{'url':'http://images.example:80/result.png?signature=preserved'}]}).encode())
        with patch('concept_images.urlopen',return_value=api) as generate, patch('concept_images.build_opener',return_value=opener):
            raw,url=ImageJobs(config=config)._request_image('synthetic')
        self.assertEqual(raw,b'image-bytes')
        self.assertEqual(url,'https://images.example/result.png?signature=preserved')
        self.assertEqual(generate.call_args.args[0].get_header('Authorization'),'Bearer private-test-key')
        # A bare URL reaches the download opener, with no Authorization headers.
        opener.open.assert_called_once_with(url,timeout=120)

    def test_existing_https_signed_url_is_preserved(self):
        url='https://images.example/result.png?signature=ABC%2FDEF'
        self.assertEqual(secure_image_url(url),url)

    def test_untrusted_schemes_credentials_and_http_nonstandard_ports_are_rejected(self):
        for url in ['file:///etc/passwd','ftp://images.example/a','http://images.example:8080/a','https://user:password@images.example/a','https:///missing-host','https://images.example:bad/a']:
            with self.subTest(url=url), self.assertRaises(ImageJobError):
                secure_image_url(url)

    def test_redirect_cannot_downgrade_to_http(self):
        with self.assertRaises(ImageJobError):
            HTTPSOnlyImageRedirect().redirect_request(None,None,302,'Found',{},'http://images.example/a')


if __name__=='__main__':
    unittest.main()
