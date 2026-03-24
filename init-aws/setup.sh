#!/bin/bash
awslocal sqs create-queue --queue-name webhook-dlq
awslocal sqs create-queue \
  --queue-name webhook-events \
  --attributes '{
    "RedrivePolicy": "{\"deadLetterTargetArn\":\"arn:aws:sqs:us-east-1:000000000000:webhook-dlq\",\"maxReceiveCount\":\"3\"}",
    "VisibilityTimeout": "30"
  }'
