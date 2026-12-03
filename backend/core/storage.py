"""
Cloudflare R2 Storage Utility

Provides S3-compatible storage operations for uploading, downloading,
and generating presigned URLs for images stored in Cloudflare R2.
"""

import boto3
from botocore.exceptions import ClientError
from django.conf import settings
import logging

logger = logging.getLogger(__name__)


class R2Storage:
    """
    Cloudflare R2 Storage client wrapper.
    
    Provides methods for:
    - Uploading files to R2
    - Deleting files from R2
    - Generating presigned URLs for secure access
    - Checking if files exist
    """
    
    _instance = None
    _client = None
    
    def __new__(cls):
        """Singleton pattern to reuse the boto3 client."""
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance
    
    @property
    def client(self):
        """Lazy initialization of boto3 client."""
        if self._client is None:
            if not settings.R2_ENDPOINT or not settings.R2_ACCESS_KEY_ID:
                logger.warning("R2 storage not configured. Check R2_* environment variables.")
                return None
            
            self._client = boto3.client(
                's3',
                endpoint_url=settings.R2_ENDPOINT,
                aws_access_key_id=settings.R2_ACCESS_KEY_ID,
                aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
                region_name='auto',  # R2 uses 'auto' for region
            )
        return self._client
    
    @property
    def bucket(self):
        """Get the configured bucket name."""
        return settings.R2_BUCKET_NAME
    
    def is_configured(self):
        """Check if R2 storage is properly configured."""
        return bool(
            settings.R2_ENDPOINT and 
            settings.R2_ACCESS_KEY_ID and 
            settings.R2_SECRET_ACCESS_KEY and
            settings.R2_BUCKET_NAME
        )
    
    def upload_file(self, file_path: str, key: str, content_type: str = None) -> bool:
        """
        Upload a file from local path to R2.
        
        Args:
            file_path: Local path to the file
            key: S3 key (path in bucket)
            content_type: Optional MIME type
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client:
            logger.error("R2 client not configured")
            return False
            
        try:
            extra_args = {}
            if content_type:
                extra_args['ContentType'] = content_type
                
            self.client.upload_file(file_path, self.bucket, key, ExtraArgs=extra_args or None)
            logger.info(f"Uploaded {file_path} to R2 as {key}")
            return True
        except ClientError as e:
            logger.error(f"Failed to upload {file_path} to R2: {e}")
            return False
    
    def upload_fileobj(self, file_obj, key: str, content_type: str = None) -> bool:
        """
        Upload a file-like object to R2.
        
        Args:
            file_obj: File-like object (must support read())
            key: S3 key (path in bucket)
            content_type: Optional MIME type
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client:
            logger.error("R2 client not configured")
            return False
            
        try:
            extra_args = {}
            if content_type:
                extra_args['ContentType'] = content_type
                
            self.client.upload_fileobj(file_obj, self.bucket, key, ExtraArgs=extra_args or None)
            logger.info(f"Uploaded file object to R2 as {key}")
            return True
        except ClientError as e:
            logger.error(f"Failed to upload file object to R2: {e}")
            return False
    
    def upload_content(self, key: str, content: str, content_type: str = 'text/plain') -> bool:
        """
        Upload string content directly to R2.
        
        Useful for uploading text files like annotation .txt files
        without needing to write to disk first.
        
        Args:
            key: S3 key (path in bucket)
            content: String content to upload
            content_type: MIME type (default: text/plain)
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client:
            logger.error("R2 client not configured")
            return False
            
        try:
            self.client.put_object(
                Bucket=self.bucket,
                Key=key,
                Body=content.encode('utf-8'),
                ContentType=content_type
            )
            logger.debug(f"Uploaded content to R2 as {key}")
            return True
        except ClientError as e:
            logger.error(f"Failed to upload content to R2: {e}")
            return False
    
    def delete_file(self, key: str) -> bool:
        """
        Delete a file from R2.
        
        Args:
            key: S3 key to delete
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client:
            logger.error("R2 client not configured")
            return False
            
        try:
            self.client.delete_object(Bucket=self.bucket, Key=key)
            logger.info(f"Deleted {key} from R2")
            return True
        except ClientError as e:
            logger.error(f"Failed to delete {key} from R2: {e}")
            return False
    
    def delete_files(self, keys: list) -> bool:
        """
        Delete multiple files from R2.
        
        Args:
            keys: List of S3 keys to delete
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client or not keys:
            return False
            
        try:
            # S3 delete_objects accepts up to 1000 keys at a time
            for i in range(0, len(keys), 1000):
                batch = keys[i:i + 1000]
                delete_objects = {'Objects': [{'Key': key} for key in batch]}
                self.client.delete_objects(Bucket=self.bucket, Delete=delete_objects)
            logger.info(f"Deleted {len(keys)} files from R2")
            return True
        except ClientError as e:
            logger.error(f"Failed to delete files from R2: {e}")
            return False
    
    def file_exists(self, key: str) -> bool:
        """
        Check if a file exists in R2.
        
        Args:
            key: S3 key to check
            
        Returns:
            True if file exists, False otherwise
        """
        if not self.client:
            return False
            
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError:
            return False
    
    def generate_presigned_url(self, key: str, expiry: int = None) -> str:
        """
        Generate a presigned URL for accessing a file.
        
        Args:
            key: S3 key
            expiry: URL expiry time in seconds (default from settings)
            
        Returns:
            Presigned URL string, or None if failed
        """
        if not self.client:
            logger.error("R2 client not configured")
            return None
            
        if expiry is None:
            expiry = settings.R2_PRESIGNED_URL_EXPIRY
            
        try:
            url = self.client.generate_presigned_url(
                'get_object',
                Params={'Bucket': self.bucket, 'Key': key},
                ExpiresIn=expiry
            )
            return url
        except ClientError as e:
            logger.error(f"Failed to generate presigned URL for {key}: {e}")
            return None
    
    def list_files(self, prefix: str = '', max_keys: int = 1000) -> list:
        """
        List files in R2 with optional prefix filter.
        
        Args:
            prefix: Filter by key prefix
            max_keys: Maximum number of keys to return
            
        Returns:
            List of file keys
        """
        if not self.client:
            return []
            
        try:
            response = self.client.list_objects_v2(
                Bucket=self.bucket,
                Prefix=prefix,
                MaxKeys=max_keys
            )
            return [obj['Key'] for obj in response.get('Contents', [])]
        except ClientError as e:
            logger.error(f"Failed to list files in R2: {e}")
            return []
    
    def download_file(self, key: str, local_path: str) -> bool:
        """
        Download a file from R2 to a local path.
        
        Args:
            key: S3 key to download
            local_path: Local file path to save to
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client:
            logger.error("R2 client not configured")
            return False
            
        try:
            self.client.download_file(self.bucket, key, local_path)
            logger.debug(f"Downloaded {key} from R2 to {local_path}")
            return True
        except ClientError as e:
            logger.error(f"Failed to download {key} from R2: {e}")
            return False
    
    def download_fileobj(self, key: str, file_obj) -> bool:
        """
        Download a file from R2 to a file-like object.
        
        Args:
            key: S3 key to download
            file_obj: File-like object to write to (must support write())
            
        Returns:
            True if successful, False otherwise
        """
        if not self.client:
            logger.error("R2 client not configured")
            return False
            
        try:
            self.client.download_fileobj(self.bucket, key, file_obj)
            logger.debug(f"Downloaded {key} from R2 to file object")
            return True
        except ClientError as e:
            logger.error(f"Failed to download {key} from R2: {e}")
            return False


# Singleton instance for use throughout the application
r2_storage = R2Storage()


# ============== Import from a user's own Cloudflare R2 bucket ==============

IMPORT_VIDEO_EXTENSIONS = ('.mp4', '.avi', '.mov', '.mkv', '.flv', '.wmv', '.webm')


class R2SourceError(Exception):
    """A problem reaching or reading the bucket, with a message safe to show the user."""


class R2Source:
    """
    A Cloudflare R2 bucket the user points at for one import.

    The user pastes the endpoint, keys and bucket name each time. They are kept only in
    this object, in memory, for as long as the request or import thread needs them. They
    are never written to the database, files or logs, and every error message passes
    through clean() so a key can never leak into a batch's error text.
    """

    def __init__(self, endpoint: str, access_key_id: str, secret_access_key: str, bucket: str):
        endpoint = (endpoint or '').strip().rstrip('/')
        if endpoint and not endpoint.startswith(('http://', 'https://')):
            endpoint = 'https://' + endpoint
        if not endpoint or not access_key_id or not secret_access_key or not bucket:
            raise R2SourceError('Enter the endpoint, access key ID, secret access key and bucket name.')
        self.bucket = bucket.strip()
        self._secrets = [s for s in (access_key_id.strip(), secret_access_key.strip()) if s]
        from botocore.config import Config
        self.client = boto3.client(
            's3',
            endpoint_url=endpoint,
            aws_access_key_id=access_key_id.strip(),
            aws_secret_access_key=secret_access_key.strip(),
            region_name='auto',
            config=Config(connect_timeout=10, read_timeout=120, retries={'max_attempts': 4}),
        )

    def clean(self, text) -> str:
        """Remove the keys from any text before it is shown or stored."""
        text = str(text)
        for s in self._secrets:
            text = text.replace(s, '***')
        return text

    def forget(self):
        """Drop the client and keys once the import is finished."""
        self.client = None
        self._secrets = []

    def _friendly(self, e: Exception) -> R2SourceError:
        from botocore.exceptions import EndpointConnectionError, NoCredentialsError
        if isinstance(e, ClientError):
            code = e.response.get('Error', {}).get('Code', '')
            msg = {
                'InvalidAccessKeyId': 'The access key ID was not accepted.',
                'SignatureDoesNotMatch': 'The secret access key does not match the access key ID.',
                'AccessDenied': 'These keys are not allowed to read this bucket.',
                'NoSuchBucket': f'No bucket named "{self.bucket}" at this endpoint.',
                'NoSuchKey': 'A file was removed from the bucket while importing.',
            }.get(code, f'The bucket refused the request ({code or "unknown error"}).')
            return R2SourceError(msg)
        if isinstance(e, EndpointConnectionError):
            return R2SourceError('Cannot reach the endpoint. Check the endpoint URL.')
        if isinstance(e, NoCredentialsError):
            return R2SourceError('Enter the access key ID and secret access key.')
        return R2SourceError(self.clean(e))

    def browse(self, prefix: str = '') -> dict:
        """
        One level of the bucket, like a folder view: the sub-folders and the video files
        directly inside [prefix]. Returns {prefix, folders: [{prefix, name}], videos:
        [{key, name, size}], other_files: int}.
        """
        prefix = (prefix or '').lstrip('/')
        if prefix and not prefix.endswith('/'):
            prefix += '/'
        folders, videos, other = [], [], 0
        try:
            pages = self.client.get_paginator('list_objects_v2').paginate(
                Bucket=self.bucket, Prefix=prefix, Delimiter='/', PaginationConfig={'MaxItems': 5000}
            )
            for page in pages:
                for cp in page.get('CommonPrefixes', []):
                    p = cp['Prefix']
                    folders.append({'prefix': p, 'name': p[len(prefix):].rstrip('/')})
                for obj in page.get('Contents', []):
                    key = obj['Key']
                    if key == prefix:
                        continue  # the "folder" placeholder object itself
                    if key.lower().endswith(IMPORT_VIDEO_EXTENSIONS):
                        videos.append({'key': key, 'name': key[len(prefix):], 'size': obj.get('Size', 0)})
                    else:
                        other += 1
        except Exception as e:
            raise self._friendly(e)
        folders.sort(key=lambda f: f['name'].lower())
        videos.sort(key=lambda v: v['name'].lower())
        return {'prefix': prefix, 'folders': folders, 'videos': videos, 'other_files': other}

    def list_videos(self, prefixes: list) -> list:
        """Every video file under the given folders, sub-folders included: [(key, size)], no duplicates."""
        found = {}
        try:
            for prefix in prefixes:
                prefix = (prefix or '').lstrip('/')
                for page in self.client.get_paginator('list_objects_v2').paginate(Bucket=self.bucket, Prefix=prefix):
                    for obj in page.get('Contents', []):
                        if obj['Key'].lower().endswith(IMPORT_VIDEO_EXTENSIONS):
                            found[obj['Key']] = obj.get('Size', 0)
        except Exception as e:
            raise self._friendly(e)
        return sorted(found.items())

    def download(self, key: str, local_path: str, on_bytes=None):
        """Download one file. [on_bytes] is called with each chunk's size."""
        try:
            self.client.download_file(self.bucket, key, local_path, Callback=on_bytes)
        except Exception as e:
            raise self._friendly(e)
